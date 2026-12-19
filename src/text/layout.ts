import type { Glyph } from 'opentype.js';
import { uniteSelf } from '../geo/boolean';
import { PathBuilder, bbox, isEmptyBBox, transformPath, type BBox, type Matrix, type Path } from '../geo/path';
import type { Align, Curve } from '../model/types';
import type { LoadedFont } from './fonts';

export interface UnitLayout {
  /**
   * Textkonturen bei Versalhöhe 1.
   * Gerader Text: Ursprung ist die Mitte des Satzspiegels (waagerecht die Mitte
   * der längsten Zeile, senkrecht die Mitte zwischen Versaloberkante der ersten
   * und Grundlinie der letzten Zeile).
   * Bogentext: Ursprung ist der Mittelpunkt des Kreises.
   */
  path: Path;
  /** Tatsächliche Ausdehnung der Konturen; null, wenn nichts zu zeichnen ist. */
  ink: BBox | null;
  /** Satzspiegel (Breite × Höhe) des geraden Satzes. */
  box: { w: number; h: number };
  /** Zeichen, für die die Schrift keine Glyphe hat. */
  missing: string[];
  curved: boolean;
  /** Zwischenspeicher für die vereinigte Kontur (siehe weldedPath). */
  welded?: Path;
}

export interface LayoutOptions {
  /** Laufweite in Prozent des Gevierts. */
  tracking: number;
  /** Zeilenabstand als Faktor des Gevierts. */
  lineHeight: number;
  align: Align;
  curve?: Curve;
  /** Radius der Grundlinie in Vielfachen der Versalhöhe (nur Bogentext). */
  radius?: number;
}

function glyphsOf(lf: LoadedFont, line: string): Glyph[] {
  try {
    return lf.font.stringToGlyphs(line);
  } catch {
    // Manche Schriften haben Ersetzungstabellen, die opentype.js nicht versteht:
    // dann zeichenweise ohne Ligaturen setzen.
    return Array.from(line).map((ch) => lf.font.charToGlyph(ch));
  }
}

/** Hängt die Kontur einer Glyphe (Ursprung auf der Grundlinie) abgebildet mit m an. */
function emitGlyph(b: PathBuilder, glyph: Glyph, em: number, m: Matrix): void {
  const X = (x: number, y: number) => m.a * x + m.c * y + m.e;
  const Y = (x: number, y: number) => m.b * x + m.d * y + m.f;
  for (const c of glyph.getPath(0, 0, em).commands) {
    switch (c.type) {
      case 'M':
        b.moveTo(X(c.x, c.y), Y(c.x, c.y));
        break;
      case 'L':
        b.lineTo(X(c.x, c.y), Y(c.x, c.y));
        break;
      case 'C':
        b.cubicTo(X(c.x1, c.y1), Y(c.x1, c.y1), X(c.x2, c.y2), Y(c.x2, c.y2), X(c.x, c.y), Y(c.x, c.y));
        break;
      case 'Q':
        b.quadTo(X(c.x1, c.y1), Y(c.x1, c.y1), X(c.x, c.y), Y(c.x, c.y));
        break;
      case 'Z':
        b.close();
        break;
    }
  }
}

/** Setzt mehrzeiligen Text und liefert die Konturen normiert auf Versalhöhe 1. */
export function layoutUnit(lf: LoadedFont, text: string, opts: LayoutOptions): UnitLayout {
  const em = 1 / lf.capRatio; // Geviertgröße, bei der Großbuchstaben 1 hoch sind
  const scale = em / lf.font.unitsPerEm;
  const tracking = (opts.tracking / 100) * em;
  const advance = opts.lineHeight * em;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const missing = new Set<string>();
  const curve = opts.curve ?? 'none';

  const set = lines.map((line) => {
    for (const ch of Array.from(line)) {
      if (!/\s/.test(ch) && lf.font.charToGlyphIndex(ch) === 0) missing.add(ch);
    }
    const glyphs = glyphsOf(lf, line);
    const placed: { glyph: Glyph; x: number; adv: number }[] = [];
    let pen = 0;
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i]!;
      if (i > 0) pen += lf.font.getKerningValue(glyphs[i - 1]!, g) * scale;
      const adv = (g.advanceWidth ?? 0) * scale;
      // Fehlende Zeichen (.notdef) werden ausgelassen statt als Kästchen gelasert.
      if (g.index !== 0) placed.push({ glyph: g, x: pen, adv });
      pen += adv + tracking;
    }
    return { placed, width: glyphs.length > 0 ? Math.max(0, pen - tracking) : 0 };
  });

  const width = Math.max(0, ...set.map((l) => l.width));
  const height = 1 + (lines.length - 1) * advance;
  const b = new PathBuilder();
  const start = (lineWidth: number): number => {
    const free = width - lineWidth;
    return -width / 2 + (opts.align === 'left' ? 0 : opts.align === 'center' ? free / 2 : free);
  };

  if (curve === 'none') {
    set.forEach((line, row) => {
      const x0 = start(line.width);
      const baseline = -height / 2 + 1 + row * advance;
      for (const { glyph, x } of line.placed) emitGlyph(b, glyph, em, { a: 1, b: 0, c: 0, d: 1, e: x0 + x, f: baseline });
    });
  } else {
    // Der Radius gilt für die äußerste Zeile; weitere Zeilen liegen weiter innen.
    // Oben steht die erste Zeile außen, unten die letzte.
    const R = Math.max(0.5, opts.radius ?? 4);
    const n = set.length;
    set.forEach((line, row) => {
      const r = Math.max(0.25, R - (curve === 'top' ? row : n - 1 - row) * advance);
      const x0 = start(line.width);
      for (const { glyph, x, adv } of line.placed) {
        // Jede Glyphe wird um die Mitte ihrer Dickte auf den Kreis gesetzt und gedreht.
        const theta = (x0 + x + adv / 2) / r;
        const rot = curve === 'top' ? theta : -theta;
        const cos = Math.cos(rot);
        const sin = Math.sin(rot);
        const px = r * Math.sin(theta);
        const py = curve === 'top' ? -r * Math.cos(theta) : r * Math.cos(theta);
        // Abbildung: erst um -adv/2 verschieben, dann drehen, dann auf den Kreis setzen.
        emitGlyph(b, glyph, em, { a: cos, b: sin, c: -sin, d: cos, e: px - (cos * adv) / 2, f: py - (sin * adv) / 2 });
      }
    });
  }
  const path = closeAll(b.build());
  const ink = bbox(path);
  return {
    path,
    ink: isEmptyBBox(ink) ? null : ink,
    box: { w: width, h: height },
    missing: [...missing],
    curved: curve !== 'none',
  };
}

/** Glyphenkonturen sind Flächen: jeder Teilpfad wird ausdrücklich geschlossen. */
function closeAll(path: Path): Path {
  const out: Path = [];
  let open = false;
  for (const c of path) {
    if (c.t === 'M' && open) out.push({ t: 'Z' });
    out.push(c);
    if (c.t === 'M') open = true;
    if (c.t === 'Z') open = false;
  }
  if (open) out.push({ t: 'Z' });
  return out;
}

const WELD_SCALE = 64;

/**
 * Konturen des Blocks mit aufgelösten Überlappungen: Wo sich Buchstaben
 * berühren oder überdecken (Schreibschriften), entsteht eine gemeinsame Kontur.
 * Das Ergebnis wird am Layout gemerkt. Scheitert die Vereinigung, bleibt es bei
 * den einzelnen Glyphen.
 */
export function weldedPath(unit: UnitLayout): Path {
  if (unit.welded) return unit.welded;
  let result = unit.path;
  if (unit.path.length > 0) {
    try {
      // In vergrößertem Maßstab rechnen: die Toleranzen von paper.js sind absolut.
      const big = transformPath(unit.path, { a: WELD_SCALE, b: 0, c: 0, d: WELD_SCALE, e: 0, f: 0 });
      const united = uniteSelf(big);
      if (united.length > 0) {
        const k = 1 / WELD_SCALE;
        result = transformPath(united, { a: k, b: 0, c: 0, d: k, e: 0, f: 0 });
      }
    } catch {
      result = unit.path;
    }
  }
  unit.welded = result;
  return result;
}

const cache = new Map<string, UnitLayout>();

export function layoutUnitCached(lf: LoadedFont, text: string, opts: LayoutOptions): UnitLayout {
  const curve = opts.curve ?? 'none';
  const radius = curve === 'none' ? 0 : Math.round((opts.radius ?? 4) * 1000) / 1000;
  const key = [lf.id, opts.tracking, opts.lineHeight, opts.align, curve, radius, text].join('\u0001');
  let hit = cache.get(key);
  if (!hit) {
    hit = layoutUnit(lf, text, { ...opts, curve, radius });
    if (cache.size > 400) cache.clear();
    cache.set(key, hit);
  }
  return hit;
}

export function clearLayoutCache(): void {
  cache.clear();
}
