import { describe, expect, it } from 'vitest';
import { FIGURES, SILHOUETTES, figurePath, silhouettePath } from '../src/art/figures';
import { compileDesign, compileSeries } from '../src/compile';
import { buildSvg } from '../src/export/svg';
import { bbox, isClosed, subpaths } from '../src/geo/path';
import { createMotif } from '../src/model/defaults';
import { adaptLayout, fitOf } from '../src/model/layout';
import { WORKSPACES } from '../src/model/types';
import { loadCurrent, saveCurrent, type KeyValueStore } from '../src/state/storage';
import { getTemplate } from '../src/templates';
import { PRESETS, PRESET_CATS, presetDesign } from '../src/templates/presets';
import { scalePart, snapAngle } from '../src/ui/Stage';
import { fonts, inkIssues, parseSvg } from './helpers';

describe('Figuren', () => {
  const all = [
    ...FIGURES.map((f) => ({ label: f.id, get: () => figurePath(f.id) })),
    ...Object.keys(SILHOUETTES).map((k) => ({ label: `Umriss ${k}`, get: () => silhouettePath(k) })),
  ];

  it('hat eindeutige Kennungen', () => {
    expect(new Set(FIGURES.map((f) => f.id)).size).toBe(FIGURES.length);
    expect(FIGURES.length).toBeGreaterThanOrEqual(70);
  });

  it.each(all)('$label: geschlossen, endlich, auf 1 normiert und mittig', ({ get }) => {
    const u = get();
    expect(u).not.toBeNull();
    const subs = subpaths(u!.path);
    expect(subs.length).toBeGreaterThan(0);
    for (const s of subs) expect(isClosed(s)).toBe(true);
    for (const c of u!.path) {
      for (const v of Object.values(c)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    }
    const b = bbox(u!.path);
    expect(Math.max(b.maxX - b.minX, b.maxY - b.minY)).toBeCloseTo(1, 6);
    expect(b.minX + b.maxX).toBeCloseTo(0, 6);
    expect(b.minY + b.maxY).toBeCloseTo(0, 6);
    // Eine Figur, von der nur ein Splitter übrig ist, wäre ein Fehler in der Flächenverrechnung.
    expect(Math.min(u!.w, u!.h)).toBeGreaterThan(0.12);
  });

  it('Umrisse bestehen aus genau einer Kontur (ein Schnitt, nichts fällt heraus)', () => {
    for (const k of Object.keys(SILHOUETTES)) expect(subpaths(silhouettePath(k)!.path).length, k).toBe(1);
  });
});

describe('Vorlagenkatalog', () => {
  it('enthält mindestens 100 Vorlagen mit eindeutigen Kennungen in bekannten Kategorien', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    const cats = new Set(PRESET_CATS.map((c) => c.id));
    for (const p of PRESETS) expect(cats.has(p.cat), p.id).toBe(true);
    expect(PRESETS.filter((p) => p.cat === 'weihnachten').length).toBeGreaterThanOrEqual(30);
  });

  it.each(PRESETS.map((p) => ({ id: p.id, preset: p })))('$id: Text und Motive liegen im Teil und überdecken sich nicht', ({ preset }) => {
    const design = presetDesign(preset);
    const c = compileDesign(design, fonts);
    expect(inkIssues(c)).toEqual([]);
    // Jede Figur der Vorlage existiert, sonst würde das Motiv stillschweigend fehlen.
    expect(c.motifs.length).toBe(design.motifs.length);
    if (preset.text) expect(c.texts.length).toBeGreaterThan(0);
  });

  it.each(PRESETS.map((p) => ({ id: p.id, preset: p })))('$id: Export enthält nur geschlossene Pfade im Format des Teils', ({ preset }) => {
    const c = compileDesign(presetDesign(preset), fonts);
    const out = buildSvg(c);
    const svg = parseSvg(out.svg);
    expect(svg.tags.filter((t) => t !== 'svg' && t !== 'path')).toEqual([]);
    expect(out.svg).not.toMatch(/transform=|<text|clip-path|<use|style=/);
    expect(svg.viewBox[2]).toBeCloseTo(c.size.w, 2);
    expect(svg.viewBox[3]).toBeCloseTo(c.size.h, 2);
    for (const p of svg.paths.filter((x) => x.stroke === '#FF0000')) {
      for (const s of subpaths(p.path)) expect(isClosed(s)).toBe(true);
    }
    // Motive werden graviert: Sie müssen als schwarze Flächen in der Datei stehen.
    if (c.motifs.length > 0) expect(svg.paths.some((p) => p.fill === '#000000')).toBe(true);
  });

  it('übernimmt den eingegebenen Text; Vorlagen ohne Text bleiben ohne Text', () => {
    for (const preset of PRESETS) {
      const d = presetDesign(preset, 'Jörg');
      if (!preset.text) {
        expect(d.texts, preset.id).toEqual([]);
        continue;
      }
      const joined = d.texts.map((t) => t.text.replace(/\n/g, '')).join('|');
      expect(joined, preset.id).toContain('Jörg');
      expect(inkIssues(compileDesign(d, fonts)), preset.id).toEqual([]);
    }
  });

  it('liegt mittig auf der Arbeitsfläche, auch mit geänderten Maßen', () => {
    const ws = WORKSPACES.laser;
    for (const preset of PRESETS) {
      const d = presetDesign(preset);
      const size = getTemplate(d.templateId).size(d.part);
      expect(Math.abs(d.pos.x + size.w / 2 - ws.width / 2), preset.id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(d.pos.y + size.h / 2 - ws.height / 2), preset.id).toBeLessThanOrEqual(0.5);
    }
  });

  it('eignet sich für die Serie (ein Teil je Name)', () => {
    for (const id of ['w-kugel-flocke', 'w-advent-zahl', 'l-tisch', 'z-lese-stern']) {
      const d = presetDesign(PRESETS.find((p) => p.id === id)!);
      d.series = { ...d.series, names: 'Anna\nBen\nÖzlem' };
      const layout = compileSeries(d, fonts, WORKSPACES.laser);
      const items = layout.sheets.flatMap((s) => s.items);
      expect(items.length, id).toBe(3);
      for (const it of items) expect(it.compiled.motifs.length, id).toBe(d.motifs.length);
    }
  });
});

describe('Anordnung bei Maßänderungen', () => {
  const preset = PRESETS.find((p) => p.id === 'w-tag-stern')!;

  it('zieht Motive und Textfelder mit, wenn das Teil größer wird', () => {
    const d = presetDesign(preset);
    const def = getTemplate(d.templateId);
    const bigger = adaptLayout(d, def.normalize({ ...d.part, width: d.part.width * 1.5, height: d.part.height * 1.5 }));
    const a = fitOf(d.templateId, d.part);
    const b = fitOf(bigger.templateId, bigger.part);
    const k = b.ry / a.ry;
    expect(bigger.motifs[0]!.size).toBeGreaterThan(d.motifs[0]!.size * 1.3);
    expect(bigger.motifs[0]!.y - b.cy).toBeCloseTo((d.motifs[0]!.y - a.cy) * k, 1);
    expect(bigger.texts[0]!.box!.h).toBeCloseTo(d.texts[0]!.box!.h * k, 1);
    expect(inkIssues(compileDesign(bigger, fonts))).toEqual([]);
  });

  it('bleibt gültig, wenn ein Rahmen den Textbereich verkleinert oder das Loch entfällt', () => {
    const d = presetDesign(preset);
    const def = getTemplate(d.templateId);
    const framed = adaptLayout(d, def.normalize({ ...d.part, frame: { style: 'dots', inset: d.part.frame.inset } }));
    expect(inkIssues(compileDesign(framed, fonts))).toEqual([]);
    const noHole = adaptLayout(d, def.normalize({ ...d.part, hole: { ...d.part.hole, mode: 'none' } }));
    expect(inkIssues(compileDesign(noHole, fonts))).toEqual([]);
  });

  it('lässt Entwürfe ohne Motive und Versatz unverändert', () => {
    const d = presetDesign(PRESETS.find((p) => p.id === 'basis-keychain')!);
    const def = getTemplate(d.templateId);
    const next = adaptLayout(d, def.normalize({ ...d.part, width: 90 }));
    expect(next.texts).toBe(d.texts);
    expect(next.motifs).toBe(d.motifs);
  });

  it('skaliert beim Ziehen am Griff Teil, Motive und Textfelder gemeinsam', () => {
    const d = presetDesign(PRESETS.find((p) => p.id === 't-key-pfote')!);
    const s = scalePart(d, 1.4);
    expect(s.part.width).toBeCloseTo(d.part.width * 1.4, 1);
    expect(s.motifs[0]!.size).toBeGreaterThan(d.motifs[0]!.size * 1.25);
    expect(inkIssues(compileDesign(s, fonts))).toEqual([]);
  });
});

describe('Motive speichern', () => {
  it('übersteht Speichern und Laden; unbekannte Figuren werden verworfen', () => {
    const mem = new Map<string, string>();
    const store: KeyValueStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
    const d = presetDesign(PRESETS.find((p) => p.id === 'w-tag-stern')!);
    d.motifs.push(createMotif({ figure: 'gibt-es-nicht' }), createMotif({ figure: 'heart', rotation: 30, op: 'cut', x: 3.5, y: -2 }));
    saveCurrent(store, d);
    const back = loadCurrent(store)!;
    expect(back.motifs.map((m) => m.figure)).toEqual(['star', 'heart']);
    expect(back.motifs[1]).toMatchObject({ rotation: 30, op: 'cut', x: 3.5, y: -2 });
    expect(back.texts[0]!.box).toEqual(d.texts[0]!.box);
  });
});

describe('Motive drehen', () => {
  it('dreht um die Motivmitte: 90° vertauscht Breite und Höhe, die Mitte bleibt', () => {
    const d = presetDesign(PRESETS.find((p) => p.id === 'w-tag-kerze')!);
    const a = compileDesign(d, fonts).motifs[0]!;
    const turned = { ...d, motifs: d.motifs.map((m) => ({ ...m, rotation: 90 })) };
    const b = compileDesign(turned, fonts).motifs[0]!;
    const size = (m: typeof a) => ({ w: m.box.maxX - m.box.minX, h: m.box.maxY - m.box.minY });
    expect(size(b).w).toBeCloseTo(size(a).h, 3);
    expect(size(b).h).toBeCloseTo(size(a).w, 3);
    expect(b.center).toEqual(a.center);
    // Die Kerze ist hoch und schmal; gedreht liegt sie quer.
    expect(size(a).h).toBeGreaterThan(size(a).w * 1.5);
    const svg = buildSvg(compileDesign(turned, fonts)).svg;
    expect(svg).not.toMatch(/transform=/);
  });

  it('bringt Winkel auf (−180, 180] und rastet bei Vielfachen von 45° ein', () => {
    expect(snapAngle(0)).toBe(0);
    expect(snapAngle(43)).toBe(45);
    expect(snapAngle(-3)).toBe(0);
    expect(snapAngle(50)).toBe(50);
    expect(snapAngle(272)).toBe(-90);
    expect(snapAngle(-181)).toBe(180);
    expect(snapAngle(370)).toBe(10);
    expect(snapAngle(100 + 15, 0)).toBe(115);
    expect(snapAngle(180 + 90, 0)).toBe(-90);
  });
});
