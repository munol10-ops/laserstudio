import { readFileSync } from 'node:fs';
import type { Compiled } from '../src/compile';
import { bbox, emptyBBox, flatten, parseD, pointInPolygon, subpaths, unionBBox, type BBox, type Path, type Pt } from '../src/geo/path';
import { BUNDLED_FONTS, parseFont, type FontLookup, type LoadedFont } from '../src/text/fonts';

const loaded = new Map<string, LoadedFont>();

export function loadFont(id: string): LoadedFont {
  let lf = loaded.get(id);
  if (!lf) {
    const meta = BUNDLED_FONTS.find((f) => f.id === id);
    if (!meta?.file) throw new Error(`Schrift ${id} fehlt`);
    const bytes = readFileSync(`public/fonts/${meta.file}`);
    lf = parseFont(meta, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    loaded.set(id, lf);
  }
  return lf;
}

export const fonts: FontLookup = (id) => (BUNDLED_FONTS.some((f) => f.id === id) ? loadFont(id) : undefined);

export interface SvgPath {
  fill: string | null;
  stroke: string | null;
  d: string;
  path: Path;
}

export interface ParsedSvg {
  width: string;
  height: string;
  viewBox: number[];
  tags: string[];
  paths: SvgPath[];
}

const attr = (tag: string, name: string): string | null => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** Bewusst einfacher Leser für die von der App erzeugten SVG-Dateien. */
export function parseSvg(svg: string): ParsedSvg {
  const tags = [...svg.matchAll(/<([a-zA-Z][\w:-]*)/g)].map((m) => m[1]!);
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
  const paths = [...svg.matchAll(/<path\b[^>]*>/g)].map((m): SvgPath => {
    const d = attr(m[0], 'd') ?? '';
    return { fill: attr(m[0], 'fill'), stroke: attr(m[0], 'stroke'), d, path: parseD(d) };
  });
  return {
    width: attr(root, 'width') ?? '',
    height: attr(root, 'height') ?? '',
    viewBox: (attr(root, 'viewBox') ?? '').split(/\s+/).map(Number),
    tags,
    paths,
  };
}

export function unionOf(paths: Path[]): BBox {
  return paths.reduce((acc, p) => unionBBox(acc, bbox(p)), emptyBBox());
}

/**
 * Prüft die fertige Geometrie eines Entwurfs: Text und Motive müssen vollständig im Teil liegen
 * (mit `margin` mm Abstand zu Außenkontur und Loch) und dürfen einander nicht überdecken.
 */
export function inkIssues(c: Compiled, margin = 0.4): string[] {
  const issues: string[] = [...c.notes];
  const outer = flatten(subpaths(c.outline)[0] ?? [], 0.05);
  const holes = c.holes.map((h) => flatten(h, 0.05));
  const rings = [outer, ...holes];
  const dist = (p: Pt): number => {
    let best = Infinity;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
        const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
        if (d < best) best = d;
      }
    }
    return best;
  };
  const items = [
    ...c.texts.map((t, i) => ({ label: `Text ${i + 1}`, path: t.path })),
    ...c.motifs.map((m, i) => ({ label: `Motiv ${i + 1}`, path: m.path })),
  ].map((it) => ({ ...it, polys: subpaths(it.path).map((s) => flatten(s, 0.1)), box: bbox(it.path) }));
  c.texts.forEach((t, i) => {
    if (t.missing.length) issues.push(`Text ${i + 1}: Zeichen fehlen (${t.missing.join(' ')})`);
    if (t.fontMissing) issues.push(`Text ${i + 1}: Schrift fehlt`);
  });
  for (const it of items) {
    let worst = Infinity;
    let out = false;
    for (const poly of it.polys) {
      for (const p of poly) {
        if (!pointInPolygon(p, outer) || holes.some((h) => pointInPolygon(p, h))) out = true;
        else worst = Math.min(worst, dist(p));
      }
    }
    if (out) issues.push(`${it.label} ragt aus dem Teil`);
    else if (worst < margin) issues.push(`${it.label} zu nah am Rand (${worst.toFixed(2)} mm)`);
  }
  const inside = (p: Pt, polys: Pt[][]) => polys.reduce((n, poly) => n + (pointInPolygon(p, poly) ? 1 : 0), 0) % 2 === 1;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      if (a.box.maxX < b.box.minX || b.box.maxX < a.box.minX || a.box.maxY < b.box.minY || b.box.maxY < a.box.minY) continue;
      const hit = a.polys.some((poly) => poly.some((p) => inside(p, b.polys))) || b.polys.some((poly) => poly.some((p) => inside(p, a.polys)));
      if (hit) issues.push(`${a.label} überdeckt ${b.label}`);
    }
  }
  return issues;
}
