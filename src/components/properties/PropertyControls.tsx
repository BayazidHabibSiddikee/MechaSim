import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export const CollapsibleSection: React.FC<{
  title: string;
  badge?: string;
  badgeTone?: 'muted' | 'accent' | 'danger';
  open: boolean;
  onToggle: () => void;
  testId?: string;
  surfaceAlt?: boolean;
  children: React.ReactNode;
}> = ({
  title,
  badge,
  badgeTone = 'muted',
  open,
  onToggle,
  testId,
  surfaceAlt = false,
  children,
}) => (
  <div
    data-testid={testId}
    className={`border-b border-[var(--fs-border)] ${surfaceAlt ? 'bg-[var(--fs-surface-alt)]' : ''}`}
  >
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--fs-elevated)]/60 transition-colors cursor-pointer"
    >
      <span className="flex items-center gap-1.5 min-w-0">
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
        )}
        <span
          className={`text-xs font-semibold truncate ${
            badgeTone === 'accent'
              ? 'text-[var(--fs-accent-text)]'
              : 'text-[var(--fs-text-2)]'
          }`}
        >
          {title}
        </span>
      </span>
      {badge && (
        <span
          className={`text-[10px] font-mono tabular-nums truncate max-w-[130px] shrink-0 ${
            badgeTone === 'danger'
              ? 'px-1.5 py-0.5 rounded bg-rose-500/15 text-[var(--fs-err-text)] border border-rose-500/35'
              : badgeTone === 'accent'
                ? 'text-[var(--fs-accent-text)]'
                : 'text-[var(--fs-text-4)]'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
    {open && <div className="px-3.5 pb-3.5 pt-0.5">{children}</div>}
  </div>
);

export const FieldRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1">
    <span className="text-[11px] text-[var(--fs-text-3)]">{label}</span>
    {children}
  </label>
);

export const NumberRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  compact?: boolean;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, compact = false, onChange }) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <FieldRow label={label}>
      <input
        type="number"
        value={focused ? draft : String(value)}
        min={min}
        max={max}
        step={step}
        onFocus={() => {
          setFocused(true);
          setDraft(String(value));
        }}
        onBlur={() => {
          setFocused(false);
          const trimmed = draft.trim();
          if (trimmed === '' || trimmed === '-') {
            setDraft(String(value));
            return;
          }
          const parsed = Number(trimmed);
          if (!Number.isNaN(parsed)) {
            onChange(Math.min(max, Math.max(min, parsed)));
          } else {
            setDraft(String(value));
          }
        }}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          if (next.trim() === '' || next === '-') return;
          const parsed = Number(next);
          if (!Number.isNaN(parsed)) {
            onChange(parsed);
          }
        }}
        className={`w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded ${
          compact ? 'px-1.5' : 'px-2'
        } py-1 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]`}
      />
    </FieldRow>
  );
};

export const CheckboxRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <label className="flex items-center justify-between py-1 cursor-pointer">
    <span className="text-xs text-[var(--fs-text-2)]">{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-4 h-4 accent-sky-500 rounded cursor-pointer"
    />
  </label>
);

export const LiveRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between">
    <span className="text-[var(--fs-text-3)]">{label}</span>
    <span className="font-mono tabular-nums font-medium text-[var(--fs-text-1)]">{value}</span>
  </div>
);
