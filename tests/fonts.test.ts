import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileDesign } from '../src/compile';
import { buildSvg } from '../src/export/svg';
import { uniteSelf } from '../src/geo/boolean';
import { bbox, flatten, subpaths, windingNumber, type Path, type Pt } from '../src/geo/path';
import { createDesign, createTextBlock } from '../src/model/defaults';
import { BUNDLED_FONTS } from '../src/text/fonts';
import { layoutUnit } from '../src/text/layout';
import { fonts, loadFont, parseSvg } from './helpers';

const SAMPLE = 'Größe ÄÖÜ ß';
const opts = { tracking: 0, lineHeight: 1.25, align: 'center' as const };

describe('Mitgelieferte Schriften', () => {
  it('zehn Schriften aus allen vier Kategorien, jede mit OFL-Lizenztext', () => {
    expect(BUNDLED_FONTS.length).toBe(10);
    expect(new Set(BUNDLED_FONTS.map((f) => f.category))).toEqual(new Set(['Serif', 'Sans', 'Script', 'Display']));
    for (const f of BUNDLED_FONTS) {
      expect(existsSync(`public/fonts/${f.file}`)).toBe(true);
      const slug = f.name.toLowerCase().replace(/\s+/g, '');
      const text = new TextDecoder().decode(readFileSync(`public/fonts/licenses/${slug}-OFL.txt`));
      expect(text).toMatch(/SIL Open Font License, Version 1\.1/i);
    }
  });

  describe.each(BUNDLED_FONTS.map((f) => [f.name, f.id] as const))('%s', (_name, id) => {
    const lf = loadFont(id);
    const count = (s: string) => subpaths(layoutUnit(lf, s, opts).path).length;
    const ink = (s: string) => layoutUnit(lf, s, opts).ink!;
    // Kleine Konturen oberhalb der halben Versalhöhe (y = 0 ist die Mitte): die Umlautpunkte.
    const dots = (s: string) =>
      subpaths(layoutUnit(lf, s, opts).path)
        .map((sub) => bbox(sub))
        .filter((b) => Math.max(b.maxX - b.minX, b.maxY - b.minY) < 0.4 && (b.minY + b.maxY) / 2 < 0).length;

    it(`„${SAMPLE}“ wird vollständig zu Pfaden`, () => {
      const unit = layoutUnit(lf, SAMPLE, opts);
      expect(unit.missing).toEqual([]);
      for (const ch of 'GrößeÄÖÜäöüß') expect(lf.font.charToGlyphIndex(ch)).toBeGreaterThan(0);
      // mindestens eine Kontur je sichtbarem Zeichen, alle geschlossen
      const subs = subpaths(unit.path);
      expect(subs.length).toBeGreaterThanOrEqual(9);
      for (const s of subs) expect(s[s.length - 1]!.t).toBe('Z');
      for (const c of unit.path) if (c.t !== 'Z') expect(Number.isFinite(c.x + c.y)).toBe(true);
      // Versalhöhe ist auf 1 normiert: Satzspiegel einzeilig = 1 hoch
      expect(unit.box.h).toBeCloseTo(1, 9);
      expect(unit.box.w).toBeGreaterThan(3);
    });

    it('Umlaute tragen ihre Punkte, ß ist ein eigenes Zeichen', () => {
      for (const [base, uml] of [['A', 'Ä'], ['O', 'Ö'], ['U', 'Ü'], ['a', 'ä'], ['o', 'ö'], ['u', 'ü']] as const) {
        expect(count(uml)).toBeGreaterThan(count(base)); // zusätzliche Konturen für die Punkte
        expect(dots(uml)).toBeGreaterThan(dots(base)); // klein und in der oberen Hälfte der Versalhöhe
      }
      expect(count('ß')).toBeGreaterThanOrEqual(1);
      expect(lf.font.charToGlyphIndex('ß')).not.toBe(lf.font.charToGlyphIndex('s'));
      expect(lf.font.charToGlyphIndex('ß')).not.toBe(lf.font.charToGlyphIndex('B'));
      const sz = ink('ß');
      expect(sz.maxX - sz.minX).toBeGreaterThan(0.2);
      expect(sz.maxY - sz.minY).toBeGreaterThan(0.5);
    });

    it('Export enthält den Text nur als Pfad', () => {
      const design = createDesign('sign');
      design.texts = [createTextBlock({ text: SAMPLE, fontId: id })];
      const out = buildSvg(compileDesign(design, fonts));
      expect(out.svg).not.toMatch(/<text|font-family|transform/i);
      expect(out.svg).not.toContain('Größe');
      const filled = parseSvg(out.svg).paths.filter((p) => p.fill === '#000000');
      expect(filled.length).toBe(1);
      const b = bbox(filled[0]!.path);
      expect(b.maxX - b.minX).toBeGreaterThan(40);
    });

    it('vereinigte Gravurfläche deckt dieselbe Fläche wie die Glyphen', () => {
      const unit = layoutUnit(lf, SAMPLE, opts);
      const united = uniteSelf(unit.path);
      const polysA = subpaths(unit.path).map((s) => flatten(s, 0.002));
      const polysB = subpaths(united).map((s) => flatten(s, 0.002));
      const inside = (p: Pt, polys: Pt[][]) => polys.reduce((n, poly) => n + windingNumber(p, poly), 0);
      const b = unit.ink!;
      let diff = 0;
      let filled = 0;
      const N = 4000;
      let seed = 12345;
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < N; i++) {
        const p = { x: b.minX + rnd() * (b.maxX - b.minX), y: b.minY + rnd() * (b.maxY - b.minY) };
        const a = inside(p, polysA) !== 0; // Original nach Nonzero
        const wb = inside(p, polysB);
        const nonzero = wb !== 0;
        const evenodd = polysB.filter((poly) => windingNumber(p, poly) !== 0).length % 2 === 1;
        if (a) filled++;
        if (a !== nonzero || a !== evenodd) diff++;
      }
      expect(filled).toBeGreaterThan(N * 0.1);
      expect(diff / N).toBeLessThan(0.004); // nur Randpunkte dürfen abweichen
    });
  });

  it('fehlende Zeichen werden gemeldet und nicht als Kästchen gesetzt', () => {
    const lf = loadFont('pacifico');
    const unit = layoutUnit(lf, 'A\u4e2dB', opts);
    expect(unit.missing).toEqual(['\u4e2d']);
    const ab: Path = layoutUnit(lf, 'AB', opts).path;
    expect(subpaths(unit.path).length).toBe(subpaths(ab).length);
  });

  it('mehrzeilig, Ausrichtung und Laufweite', () => {
    const lf = loadFont('lato');
    const one = layoutUnit(lf, 'Hallo', opts);
    const two = layoutUnit(lf, 'Hallo\nWelt', opts);
    expect(two.box.h).toBeCloseTo(1 + 1.25 / lf.capRatio, 9);
    expect(two.box.w).toBeCloseTo(one.box.w, 9);
    const wide = layoutUnit(lf, 'Hallo', { ...opts, tracking: 20 });
    expect(wide.box.w).toBeCloseTo(one.box.w + 4 * 0.2 / lf.capRatio, 6);
    const left = layoutUnit(lf, 'Hallo\nWe', { ...opts, align: 'left' });
    const right = layoutUnit(lf, 'Hallo\nWe', { ...opts, align: 'right' });
    const lastLine = (p: Path) => bbox(subpaths(p).slice(-2).flat());
    expect(lastLine(left.path).minX).toBeLessThan(lastLine(right.path).minX - 1);
    // Großbuchstabe H ist genau 1 hoch
    const h = layoutUnit(lf, 'H', opts).ink!;
    expect(h.maxY - h.minY).toBeCloseTo(1, 2);
  });
});
