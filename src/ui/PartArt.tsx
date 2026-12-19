import { memo, useMemo } from 'react';
import type { Compiled } from '../compile';
import { toD } from '../geo/path';

export const PREVIEW_COLOR = {
  material: '#e7d2ad',
  engrave: '#2a1c10',
  score: '#1f45ff',
  cut: '#ff2a2a',
};

interface PartArtProps {
  compiled: Compiled;
  /** Linienstärke in mm (der Aufrufer rechnet aus Pixeln um). */
  sw: number;
}

/** Zeichnet das Teil in Teilkoordinaten: Material, Gravur, Ritz- und Schnittlinien. */
export const PartArt = memo(function PartArt({ compiled, sw }: PartArtProps) {
  const d = useMemo(() => {
    const cutTexts = compiled.texts.filter((t) => t.op === 'cut');
    const cutMotifs = compiled.motifs.filter((m) => m.op === 'cut');
    return {
      // Even-odd: Löcher, ausgeschnittene Buchstaben und Motive erscheinen als Durchbruch.
      material: toD([...compiled.outline, ...compiled.holes.flat(), ...cutTexts.flatMap((t) => t.path), ...cutMotifs.flatMap((m) => m.path)], 2),
      cut: toD([...compiled.outline, ...compiled.holes.flat()], 2),
      frame: compiled.frame.map((f) => ({ op: f.op, d: toD(f.path, 2) })),
      texts: [...compiled.motifs, ...compiled.texts].map((t) => ({ id: t.id, op: t.op, d: toD(t.path, 2) })),
    };
  }, [compiled]);

  return (
    <g>
      <path d={d.material} fill={PREVIEW_COLOR.material} fillRule="evenodd" />
      {d.frame.map((f, i) =>
        f.op === 'engrave' ? (
          <path key={i} d={f.d} fill={PREVIEW_COLOR.engrave} />
        ) : (
          <path key={i} d={f.d} fill="none" stroke={PREVIEW_COLOR.score} strokeWidth={sw} strokeLinejoin="round" />
        ),
      )}
      {d.texts.map((t) =>
        t.op === 'engrave' ? (
          <path key={t.id} d={t.d} fill={PREVIEW_COLOR.engrave} />
        ) : (
          <path
            key={t.id}
            d={t.d}
            fill="none"
            stroke={t.op === 'cut' ? PREVIEW_COLOR.cut : PREVIEW_COLOR.score}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
        ),
      )}
      <path d={d.cut} fill="none" stroke={PREVIEW_COLOR.cut} strokeWidth={sw} strokeLinejoin="round" />
    </g>
  );
});

/** Kleine, nicht interaktive Vorschau (Galerie, Entwürfe). */
export function Thumb({ compiled, label }: { compiled: Compiled; label: string }) {
  const b = compiled.bbox;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const pad = Math.max(w, h) * 0.06;
  const sw = Math.max(w, h) / 160;
  return (
    <svg
      className="thumb"
      role="img"
      aria-label={label}
      viewBox={`${b.minX - pad} ${b.minY - pad} ${w + 2 * pad} ${h + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <PartArt compiled={compiled} sw={sw} />
    </svg>
  );
}
