import { describe, expect, it } from 'vitest';
import { checkWorkspace, compileDesign } from '../src/compile';
import { buildSvg } from '../src/export/svg';
import { bbox, flatten, isClosed, pointInPolygon, subpaths } from '../src/geo/path';
import { createDesign, createTextBlock } from '../src/model/defaults';
import { WORKSPACES, type Design, type FrameStyle, type TemplateId } from '../src/model/types';
import { TEMPLATES, getTemplate } from '../src/templates';
import { silhouettePath } from '../src/art/figures';
import { fonts, parseSvg, unionOf } from './helpers';

const FRAMES: FrameStyle[] = ['none', 'double', 'deco', 'wave', 'dots', 'laurel', 'geo'];
const TOL = 0.01;

/** Eingegebene Maße und die daraus erwarteten Außenmaße (mm) je Vorlage. */
type Case = { set: (d: Design) => void; expect: { w: number; h: number } };
const CASES: Record<string, Case[]> = {
  keychain: [
    { set: () => {}, expect: { w: 60, h: 22 } },
    { set: (d) => Object.assign(d.part, { width: 83.5, height: 31.25, radius: 6 }), expect: { w: 83.5, h: 31.25 } },
  ],
  sign: [
    { set: () => {}, expect: { w: 140, h: 50 } },
    { set: (d) => Object.assign(d.part, { width: 200, height: 80, radius: 0 }), expect: { w: 200, h: 80 } },
  ],
  coasterRound: [
    { set: () => {}, expect: { w: 90, h: 90 } },
    { set: (d) => Object.assign(d.part, { width: 101.3 }), expect: { w: 101.3, h: 101.3 } },
  ],
  coasterHex: [
    // Schlüsselweite s, Eckenradius r: Breite = 2·(s/√3 − r·(1/cos30° − 1))
    { set: () => {}, expect: { w: 2 * (90 / Math.sqrt(3) - 4 * (1 / Math.cos(Math.PI / 6) - 1)), h: 90 } },
    { set: (d) => Object.assign(d.part, { height: 100, radius: 0 }), expect: { w: 200 / Math.sqrt(3), h: 100 } },
  ],
  giftTag: [
    { set: () => {}, expect: { w: 45, h: 80 } },
    { set: (d) => Object.assign(d.part, { width: 50.5, height: 90, extra: 15, radius: 6 }), expect: { w: 50.5, h: 90 } },
  ],
  ornament: [
    // Durchmesser + Kappenhöhe
    { set: () => {}, expect: { w: 70, h: 79 } },
    { set: (d) => Object.assign(d.part, { width: 85, extra: 12.5 }), expect: { w: 85, h: 97.5 } },
  ],
  bookmark: [
    { set: () => {}, expect: { w: 40, h: 150 } },
    { set: (d) => Object.assign(d.part, { width: 35, height: 180.4, radius: 17.5 }), expect: { w: 35, h: 180.4 } },
  ],
  label: [
    { set: () => {}, expect: { w: 70, h: 40 } },
    { set: (d) => Object.assign(d.part, { width: 90, height: 55, variant: 'oval' }), expect: { w: 90, h: 55 } },
    { set: (d) => Object.assign(d.part, { width: 64.2, height: 33, variant: 'rounded', radius: 8 }), expect: { w: 64.2, h: 33 } },
  ],
  stake: [
    { set: () => {}, expect: { w: 70, h: 120 } },
    { set: (d) => Object.assign(d.part, { width: 55.5, height: 150, extra: 25 }), expect: { w: 55.5, h: 150 } },
  ],
};

/** Freie Umrisse: Die Breite ist die Eingabe, die Höhe folgt aus dem Seitenverhältnis der Figur. */
function casesFor(id: TemplateId): Case[] {
  const fixed = CASES[id];
  if (fixed) return fixed;
  const u = silhouettePath(id.replace(/^fig-/, ''))!;
  const def = getTemplate(id);
  return [
    {
      set: (d) => {
        d.part.width = 64.5;
        d.part.hole.mode = 'none';
      },
      expect: { w: 64.5, h: (64.5 * u.h) / u.w },
    },
    // Mit Öse wächst nur die Höhe; die Breite bleibt die Eingabe.
    { set: () => {}, expect: { w: def.defaults.width, h: def.size(def.normalize(def.defaults)).h } },
  ];
}

function exportOf(design: Design) {
  const compiled = compileDesign(design, fonts);
  return { compiled, out: buildSvg(compiled) };
}

describe.each(TEMPLATES.map((t) => [t.name, t.id] as const))('Export der Vorlage „%s“', (_name, id) => {
  it.each(casesFor(id).map((c, i) => [i + 1, c] as const))('Fall %i: nur Pfade, kein Text, kein transform, Außenmaße exakt', (_i, c) => {
    for (const frame of FRAMES) {
      const design = createDesign(id);
      c.set(design);
      design.part.frame.style = frame;
      const { out } = exportOf(design);
      const svg = parseSvg(out.svg);

      expect(out.svg).not.toMatch(/<text/i);
      expect(out.svg).not.toMatch(/transform/i);
      expect(out.svg).not.toMatch(/clipPath|<mask|<filter|<use|<style|\sclass=|\sstyle=|<g\b|<defs/i);
      expect(new Set(svg.tags)).toEqual(new Set(['svg', 'path']));
      expect(svg.paths.length).toBeGreaterThan(0);

      // Maße in mm, viewBox 1 Einheit = 1 mm
      expect(svg.width).toMatch(/^[\d.]+mm$/);
      expect(svg.height).toMatch(/^[\d.]+mm$/);
      expect(svg.viewBox[0]).toBe(0);
      expect(svg.viewBox[1]).toBe(0);
      expect(svg.viewBox[2]).toBeCloseTo(parseFloat(svg.width), 6);
      expect(svg.viewBox[3]).toBeCloseTo(parseFloat(svg.height), 6);

      // Farb-Konvention
      for (const p of svg.paths) {
        const kind = `${p.fill}/${p.stroke}`;
        expect(['none/#FF0000', 'none/#0000FF', '#000000/none']).toContain(kind);
        expect(p.d).not.toMatch(/[^MLCZ\d\s.-]/); // nur absolute Befehle
      }

      // Außenmaße der Schnittkontur gegen die Eingabe
      const cuts = svg.paths.filter((p) => p.stroke === '#FF0000');
      const box = unionOf(cuts.map((p) => p.path));
      expect(Math.abs(box.maxX - box.minX - c.expect.w)).toBeLessThanOrEqual(TOL);
      expect(Math.abs(box.maxY - box.minY - c.expect.h)).toBeLessThanOrEqual(TOL);
      // Standardtext liegt innerhalb des Teils: Dokument = Teil
      expect(Math.abs(parseFloat(svg.width) - c.expect.w)).toBeLessThanOrEqual(TOL);
      expect(Math.abs(parseFloat(svg.height) - c.expect.h)).toBeLessThanOrEqual(TOL);

      // Schnittkonturen: je Pfad genau eine geschlossene Kontur, Außenkontur zuletzt
      for (const p of cuts) {
        expect(subpaths(p.path).length).toBe(1);
        expect(isClosed(p.path)).toBe(true);
      }
      const last = bbox(cuts[cuts.length - 1]!.path);
      expect(last.maxX - last.minX).toBeCloseTo(c.expect.w, 2);
      expect(last.maxY - last.minY).toBeCloseTo(c.expect.h, 2);

      // Rahmen und Gravur bleiben innerhalb der Außenkontur
      const all = unionOf(svg.paths.map((p) => p.path));
      expect(all.minX).toBeGreaterThanOrEqual(-TOL);
      expect(all.minY).toBeGreaterThanOrEqual(-TOL);
      expect(all.maxX).toBeLessThanOrEqual(c.expect.w + TOL);
      expect(all.maxY).toBeLessThanOrEqual(c.expect.h + TOL);
      for (const p of svg.paths) for (const cmd of p.path) if (cmd.t !== 'Z') expect(Number.isFinite(cmd.x + cmd.y)).toBe(true);
    }
  });

  it('Löcher stehen vor der Außenkontur und liegen im Teil', () => {
    const def = getTemplate(id);
    for (const mode of def.holeModes.filter((m) => m !== 'none')) {
      const design = createDesign(id);
      design.part.hole.mode = mode;
      const { compiled, out } = exportOf(design);
      const cuts = parseSvg(out.svg).paths.filter((p) => p.stroke === '#FF0000');
      expect(cuts.length).toBe(compiled.holes.length + 1);
      const outline = flatten(cuts[cuts.length - 1]!.path);
      for (const hole of cuts.slice(0, -1)) {
        const b = bbox(hole.path);
        expect(b.maxX - b.minX).toBeCloseTo(design.part.hole.diameter, 3);
        for (const pt of flatten(hole.path)) expect(pointInPolygon(pt, outline)).toBe(true);
      }
    }
  });
});

describe('Rahmen', () => {
  it('jeder Rahmenstil liegt bei jeder Vorlage vollständig innerhalb der Schnittkontur', () => {
    for (const t of TEMPLATES.filter((x) => !x.noFrame)) {
      for (const variant of t.variants?.map((v) => v.value) ?? ['']) {
        for (const frame of FRAMES.filter((f) => f !== 'none')) {
          const design = createDesign(t.id);
          design.part.variant = variant;
          design.part.frame.style = frame;
          design.part.hole.mode = 'none';
          const c = compileDesign(design, fonts);
          expect(c.frame.length, `${t.id}/${variant}/${frame}`).toBeGreaterThan(0);
          const outline = flatten(c.outline, 0.01);
          for (const item of c.frame) {
            for (const sub of subpaths(item.path)) {
              for (const pt of flatten(sub, 0.05)) {
                expect(pointInPolygon(pt, outline), `${t.id}/${variant}/${frame} bei ${pt.x.toFixed(2)},${pt.y.toFixed(2)}`).toBe(true);
              }
            }
          }
        }
      }
    }
  });

  it('Standardentwürfe sind konfliktfrei; Kollision von Rahmen und Loch wird gemeldet', () => {
    for (const t of TEMPLATES) expect(compileDesign(createDesign(t.id), fonts).notes, t.id).toEqual([]);

    const tag = createDesign('giftTag');
    tag.part.frame.style = 'geo';
    expect(compileDesign(tag, fonts).notes.join(' ')).toMatch(/Rahmen kreuzt/);

    const key = createDesign('keychain');
    key.part.hole = { mode: 'top', diameter: 12, margin: 15 };
    expect(compileDesign(key, fonts).notes.join(' ')).toMatch(/nicht vollständig im Teil/);
  });

  it('zu kleiner Platz ergibt keinen Rahmen statt kaputter Geometrie', () => {
    const design = createDesign('keychain');
    Object.assign(design.part, { width: 20, height: 10, radius: 5 });
    design.part.frame = { style: 'laurel', inset: 30 };
    const c = compileDesign(design, fonts);
    expect(c.frame.length).toBe(0);
    expect(buildSvg(c).svg).toMatch(/#FF0000/);
  });
});

describe('Bearbeitungsarten und Reihenfolge', () => {
  it('Text wird je nach Wahl gefüllt, geritzt oder geschnitten', () => {
    const design = createDesign('sign');
    design.part.frame.style = 'none';
    design.texts = [
      createTextBlock({ text: 'AB', op: 'engrave', autoFit: false, size: 8, y: -12 }),
      createTextBlock({ text: 'AB', op: 'score', autoFit: false, size: 8 }),
      createTextBlock({ text: 'AB', op: 'cut', autoFit: false, size: 8, y: 12 }),
    ];
    const svg = parseSvg(exportOf(design).out.svg);
    const kinds = svg.paths.map((p) => (p.fill === '#000000' ? 'E' : p.stroke === '#0000FF' ? 'S' : 'C')).join('');
    // Gravur, dann Ritzen, dann Schneiden
    expect(kinds).toMatch(/^E+S+C+$/);
    // A (1 Punze) + B (2 Punzen) + 2 Buchstaben + Außenkontur = 6 Schnittkonturen
    expect(kinds.replace(/[^C]/g, '').length).toBe(6);
  });

  it('keine Schnittkontur steht vor einer Kontur, die in ihr liegt', () => {
    const design = createDesign('coasterRound');
    design.part.hole.mode = 'top';
    design.texts = [createTextBlock({ text: 'BÖ8', op: 'cut', fontId: 'poppins' })];
    const cuts = parseSvg(exportOf(design).out.svg).paths.filter((p) => p.stroke === '#FF0000');
    const polys = cuts.map((c) => flatten(c.path));
    for (let i = 0; i < polys.length; i++) {
      for (let j = i + 1; j < polys.length; j++) {
        // spätere Kontur j darf nicht innerhalb der früheren Kontur i liegen
        expect(pointInPolygon(polys[j]![0]!, polys[i]!)).toBe(false);
      }
    }
    expect(cuts.length).toBeGreaterThan(8);
  });

  it('Text außerhalb des Teils vergrößert das Dokument, Koordinaten bleiben ≥ 0', () => {
    const design = createDesign('keychain');
    design.texts = [createTextBlock({ text: 'Lang', autoFit: false, size: 10, x: -40 })];
    const { out } = exportOf(design);
    const svg = parseSvg(out.svg);
    expect(out.width).toBeGreaterThan(60);
    const all = unionOf(svg.paths.map((p) => p.path));
    expect(all.minX).toBeGreaterThanOrEqual(-0.001);
    expect(all.maxX).toBeLessThanOrEqual(out.width + 0.001);
  });

  it('automatisches Einpassen hält den Text im Textbereich', () => {
    // Formen ohne Vorgabetext (Schneeflocke, Mond, Schmetterling) haben keinen nennenswerten Textbereich.
    for (const t of TEMPLATES.filter((x) => x.defaultText !== '')) {
      for (const text of ['I', 'Ein ziemlich langer Name', 'Zeile 1\nZeile 2\nZeile 3']) {
        const design = createDesign(t.id, text);
        const c = compileDesign(design, fonts);
        const ink = bbox(c.texts[0]!.path);
        const label = `${t.id} „${text.replace(/\n/g, '|')}“ Größe ${c.texts[0]!.size.toFixed(2)}`;
        expect(ink.minX, label).toBeGreaterThanOrEqual(c.fit.cx - c.fit.rx - 1e-6);
        expect(ink.maxX, label).toBeLessThanOrEqual(c.fit.cx + c.fit.rx + 1e-6);
        expect(ink.minY, label).toBeGreaterThanOrEqual(c.fit.cy - c.fit.ry - 1e-6);
        expect(ink.maxY, label).toBeLessThanOrEqual(c.fit.cy + c.fit.ry + 1e-6);
        // und damit innerhalb der Außenkontur
        const outline = flatten(c.outline);
        for (const sub of subpaths(c.texts[0]!.path)) expect(pointInPolygon(flatten(sub)[0]!, outline)).toBe(true);
      }
    }
  });
});

describe('Warnung zur Arbeitsfläche', () => {
  it('meldet zu große und über den Rand ragende Designs', () => {
    const design = createDesign('sign');
    const ok = checkWorkspace(compileDesign(design, fonts), design.pos, WORKSPACES.laser);
    expect(ok.message).toBeNull();

    const moved = checkWorkspace(compileDesign(design, fonts), { x: 400, y: 10 }, WORKSPACES.laser);
    expect(moved.outside).toBe(true);
    expect(moved.tooLarge).toBe(false);
    expect(moved.message).toMatch(/Rand/);

    design.part.width = 426;
    design.part.height = 320;
    const full = checkWorkspace(compileDesign(design, fonts), { x: 0, y: 0 }, WORKSPACES.laser);
    expect(full.message).toBeNull();
    const print = checkWorkspace(compileDesign(design, fonts), { x: 0, y: 0 }, WORKSPACES.print);
    expect(print.tooLarge).toBe(true);
    expect(print.message).toMatch(/größer/);
  });
});
