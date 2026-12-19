import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

const round = (v: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

export const fmt = (v: number, digits = 2): string => String(round(v, digits)).replace('.', ',');

interface NumFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  hint?: string;
  onChange(value: number): void;
}

/** Zahlenfeld mit Schrittknöpfen; akzeptiert Komma und Punkt als Dezimaltrenner. */
export function NumField({ label, value, min, max, step = 1, unit = 'mm', disabled, hint, onChange }: NumFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(null);
  }, [value]);

  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const parse = (s: string): number | null => {
    const v = parseFloat(s.replace(',', '.'));
    return Number.isFinite(v) ? v : null;
  };
  const nudge = (dir: number) => {
    setDraft(null);
    onChange(round(clamp(value + dir * step), 3));
  };

  return (
    <div className={`field${disabled ? ' is-disabled' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="num">
        <button type="button" aria-label={`${label} verringern`} disabled={disabled || value <= min} onClick={() => nudge(-1)}>
          −
        </button>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
          value={draft ?? fmt(value)}
          onFocus={(e) => {
            focused.current = true;
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            const v = parse(e.target.value);
            // Zwischenstände außerhalb des Bereichs (z. B. „1“ auf dem Weg zu „15“) noch nicht übernehmen.
            if (v !== null && v >= min && v <= max) onChange(v);
          }}
          onBlur={() => {
            focused.current = false;
            const v = draft === null ? null : parse(draft);
            if (v !== null && clamp(v) !== value) onChange(clamp(v));
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              nudge(1);
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              nudge(-1);
            }
          }}
        />
        {unit && <span className="unit">{unit}</span>}
        <button type="button" aria-label={`${label} erhöhen`} disabled={disabled || value >= max} onClick={() => nudge(1)}>
          +
        </button>
      </div>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange(value: T): void;
}

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            title={o.title}
            className={o.value === value ? 'is-active' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="section">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}
