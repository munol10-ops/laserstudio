import { describe, expect, it } from 'vitest';
import { compileDesign, compileSeries, parseNames } from '../src/compile';
import { buildSvg } from '../src/export/svg';
import { bbox, flatten, isClosed, pointInPolygon, subpaths, windingNumber, type Path, type Pt } from '../src/geo/path';
import { createDesign, createTextBlock } from '../src/model/defaults';
import { WORKSPACES, type Design } from '../src/model/types';
import { sanitizeDesign } from '../src/state/storage';
import { layoutUnit, weldedPath } from '../src/text/layout';
import { fonts, loadFont, parseSvg, unionOf } from './helpers';

function coaster(text: Partial<ReturnType<typeof createTextBlock>>): Design {
  const d = createDesign('coasterRound');
  d.part.frame.style = 'none';
  d.texts = [createTextBlock({ autoFit: false, size: 6, curveRadius: 30, ...text })];
  return d;
}

/** Zählt echte Kreuzungen zwischen Strecken verschiedener Konturen. */
function crossings(path: Path, tol = 0.02): number {
  const polys = subpaths(path).map((s) => flatten(s, tol));
  const boxes = subpaths(path).map((s) => bbox(s));
  const cross = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  let n = 0;
  for (let i = 0; i < polys.length; i++) {
    for (let j = i + 1; j < polys.length; j++) {
      const A = boxes[i]!;
      const B = boxes[j]!;
      if (A.maxX < B.minX || B.maxX < A.minX || A.maxY < B.minY || B.maxY < A.minY) continue;
      const P = polys[i]!;
      const Q = polys[j]!;
      for (let a = 0; a < P.length; a++) {
        const p1 = P[a]!;
        const p2 = P[(a + 1) % P.length]!;
        for (let b = 0; b < Q.length; b++) {
          const q1 = Q[b]!;
          const q2 = Q[(b + 1) % Q.length]!;
          const d1 = cross(p1, p2, q1);
          const d2 = cross(p1, p2, q2);
          const d3 = cross(q1, q2, p1);
          const d4 = cross(q1, q2, p2);
          if (d1 * d2 < -1e-12 && d3 * d4 < -1e-12) n++;
        }
      }
    }
  }
  return n;
}

describe('Text auf Kreisbogen', () => {
  const R = 30;
  const s = 6;

  it('oben: Grundlinie liegt auf dem Kreis, Buchstaben zeigen nach außen', () => {
    const c = compileDesign(coaster({ text: 'I', curve: 'top' }), fonts);
    const t = c.texts[0]!;
    const b = bbox(t.path);
    expect(t.radius).toBe(R);
    expect(t.center.x).toBeCloseTo(45, 6);
    expect(b.maxY).toBeCloseTo(t.center.y - R, 1); // Fuß des I auf der Grundlinie
    expect(b.minY).toBeCloseTo(t.center.y - R - s, 1); // Kopf eine Versalhöhe weiter außen
    expect((b.minX + b.maxX) / 2).toBeCloseTo(45, 2);
  });

  it('unten: Grundlinie liegt auf dem Kreis, Buchstaben zeigen zur Mitte', () => {
    const c = compileDesign(coaster({ text: 'I', curve: 'bottom' }), fonts);
    const t = c.texts[0]!;
    const b = bbox(t.path);
    expect(b.maxY).toBeCloseTo(t.center.y + R, 1);
    expect(b.minY).toBeCloseTo(t.center.y + R - s, 1);
  });

  it('alle Konturpunkte liegen im Ring zwischen Grundlinie und Versalhöhe', () => {
    for (const curve of ['top', 'bottom'] as const) {
      const c = compileDesign(coaster({ text: 'HEIMATHAFEN', curve }), fonts);
      const t = c.texts[0]!;
      const [lo, hi] = curve === 'top' ? [R, R + s] : [R - s, R];
      for (const sub of subpaths(t.path)) {
        for (const p of flatten(sub)) {
          const d = Math.hypot(p.x - t.center.x, p.y - t.center.y);
          expect(d).toBeGreaterThan(lo - 0.15);
          expect(d).toBeLessThan(hi + 0.45); // Ecken gerader Buchstaben stehen minimal über
        }
      }
      // symmetrisch zur senkrechten Achse, oben bzw. unten am Kreis
      const b = bbox(t.path);
      expect((b.minX + b.maxX) / 2).toBeCloseTo(t.center.x, 0);
      if (curve === 'top') expect(b.maxY).toBeLessThan(t.center.y);
      else expect(b.minY).toBeGreaterThan(t.center.y);
    }
  });

  it('liest sich oben wie unten von links nach rechts', () => {
    for (const curve of ['top', 'bottom'] as const) {
      const c = compileDesign(coaster({ text: 'LIL', curve }), fonts);
      const xs = subpaths(c.texts[0]!.path).map((sub) => {
        const b = bbox(sub);
        return (b.minX + b.maxX) / 2;
      });
      expect(xs.length).toBe(3);
      expect(xs[0]!).toBeLessThan(xs[1]!);
      expect(xs[1]!).toBeLessThan(xs[2]!);
      // das L links: sein Fuß (breiter Teil) zeigt nach rechts -> Kontur ist gedreht, nicht gespiegelt
      const first = flatten(subpaths(c.texts[0]!.path)[0]!);
      const area = first.reduce((a, p, i) => {
        const q = first[(i + 1) % first.length]!;
        return a + p.x * q.y - q.x * p.y;
      }, 0);
      const straight = flatten(subpaths(layoutUnit(loadFont('lato'), 'L', { tracking: 0, lineHeight: 1.25, align: 'center' }).path)[0]!);
      const area0 = straight.reduce((a, p, i) => {
        const q = straight[(i + 1) % straight.length]!;
        return a + p.x * q.y - q.x * p.y;
      }, 0);
      expect(Math.sign(area)).toBe(Math.sign(area0)); // Umlaufsinn erhalten = keine Spiegelung
    }
  });

  it('mehrzeilig: weitere Zeilen liegen weiter innen', () => {
    const c = compileDesign(coaster({ text: 'I\nI', curve: 'top', lineHeight: 1.25 }), fonts);
    const t = c.texts[0]!;
    const radii = subpaths(t.path).map((sub) => t.center.y - bbox(sub).maxY);
    const adv = (1.25 / loadFont('lato').capRatio) * s;
    expect(radii[0]!).toBeCloseTo(R, 1);
    expect(radii[1]!).toBeCloseTo(R - adv, 1);
  });

  it('automatisches Einpassen: bleibt im Textbereich und überspannt höchstens 150°', () => {
    for (const curve of ['top', 'bottom'] as const) {
      for (const text of ['Prost', 'Ein sehr langer Spruch für den Untersetzer']) {
        const d = createDesign('coasterRound');
        d.texts = [createTextBlock({ text, curve, autoFit: true, curveRadius: 0 })];
        const c = compileDesign(d, fonts);
        const t = c.texts[0]!;
        const fitR = Math.min(c.fit.rx, c.fit.ry);
        let minA = Infinity;
        let maxA = -Infinity;
        for (const sub of subpaths(t.path)) {
          for (const p of flatten(sub)) {
            const dx = p.x - t.center.x;
            const dy = p.y - t.center.y;
            expect(Math.hypot(dx, dy)).toBeLessThan(fitR + 0.05 * t.size + 0.3);
            const a = curve === 'top' ? Math.atan2(dx, -dy) : Math.atan2(dx, dy);
            minA = Math.min(minA, a);
            maxA = Math.max(maxA, a);
          }
        }
        expect(maxA - minA).toBeLessThan((150 * Math.PI) / 180 + 0.12);
        expect(t.size).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('Export bleibt reine Pfadgeometrie', () => {
    const out = buildSvg(compileDesign(coaster({ text: 'Größe ÄÖÜ ß', curve: 'top' }), fonts));
    expect(out.svg).not.toMatch(/<text|transform|textPath/i);
    expect(new Set(parseSvg(out.svg).tags)).toEqual(new Set(['svg', 'path']));
  });

  it('ältere Entwürfe ohne die neuen Felder laden mit Vorgaben', () => {
    const old = JSON.parse(JSON.stringify(createDesign('label'))) as Record<string, unknown>;
    delete old['series'];
    const texts = old['texts'] as Record<string, unknown>[];
    delete texts[0]!['curve'];
    delete texts[0]!['weld'];
    delete texts[0]!['curveRadius'];
    const d = sanitizeDesign(old)!;
    expect(d.texts[0]!.curve).toBe('none');
    expect(d.texts[0]!.weld).toBe(true);
    expect(d.series).toEqual({ names: '', blockId: null, gap: 3, margin: 5 });
  });
});

describe('Schreibschrift als Schnittkontur', () => {
  const opts = { tracking: 0, lineHeight: 1.25, align: 'center' as const };

  it.each(['pacifico', 'great-vibes'])('%s: vereinigte Konturen kreuzen sich nicht mehr', (id) => {
    const unit = layoutUnit(loadFont(id), 'Annabell', opts);
    const welded = weldedPath(unit);
    expect(crossings(unit.path, 0.004)).toBeGreaterThan(0); // einzelne Glyphen überlappen
    expect(crossings(welded, 0.004)).toBe(0);
    expect(subpaths(welded).length).toBeLessThan(subpaths(unit.path).length);
    for (const s of subpaths(welded)) expect(isClosed(s)).toBe(true);

    // gleiche Fläche wie die einzelnen Glyphen (Stichproben, nur Randpunkte dürfen abweichen)
    const A = subpaths(unit.path).map((s) => flatten(s, 0.002));
    const B = subpaths(welded).map((s) => flatten(s, 0.002));
    const wn = (p: Pt, polys: Pt[][]) => polys.reduce((n, poly) => n + windingNumber(p, poly), 0);
    const b = unit.ink!;
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    let diff = 0;
    const N = 3000;
    for (let i = 0; i < N; i++) {
      const p = { x: b.minX + rnd() * (b.maxX - b.minX), y: b.minY + rnd() * (b.maxY - b.minY) };
      if ((wn(p, A) !== 0) !== (wn(p, B) !== 0)) diff++;
    }
    expect(diff / N).toBeLessThan(0.004);
  });

  it('Schnitt- und Ritztext werden vereinigt exportiert, abschaltbar je Block', () => {
    const make = (op: 'cut' | 'score', weld: boolean) => {
      const d = createDesign('sign');
      d.part.frame.style = 'none';
      d.texts = [createTextBlock({ text: 'Anna', fontId: 'pacifico', op, weld })];
      return compileDesign(d, fonts);
    };
    for (const op of ['cut', 'score'] as const) {
      const on = make(op, true).texts[0]!;
      const off = make(op, false).texts[0]!;
      expect(crossings(on.path)).toBe(0);
      expect(crossings(off.path)).toBeGreaterThan(0);
      expect(on.exportPath()).toBe(on.path); // Vorschau und Export sind dieselbe Kontur
    }
    // im SVG: weniger Schnittkonturen, weiterhin innen vor außen, alle geschlossen
    const cutsOn = parseSvg(buildSvg(make('cut', true)).svg).paths.filter((p) => p.stroke === '#FF0000');
    const cutsOff = parseSvg(buildSvg(make('cut', false)).svg).paths.filter((p) => p.stroke === '#FF0000');
    expect(cutsOn.length).toBeLessThan(cutsOff.length);
    const polys = cutsOn.map((c) => flatten(c.path));
    for (let i = 0; i < polys.length; i++) {
      expect(isClosed(cutsOn[i]!.path)).toBe(true);
      for (let j = i + 1; j < polys.length; j++) expect(pointInPolygon(polys[j]![0]!, polys[i]!)).toBe(false);
    }
  });

  it('gravierter Text: Vorschau unverändert, Export vereinigt', () => {
    const d = createDesign('sign');
    d.texts = [createTextBlock({ text: 'Anna', fontId: 'pacifico', op: 'engrave' })];
    const t = compileDesign(d, fonts).texts[0]!;
    expect(crossings(t.path)).toBeGreaterThan(0);
    expect(crossings(t.exportPath())).toBe(0);
    expect(t.exportPath()).toBe(t.exportPath()); // wird nur einmal berechnet
  });

  it('funktioniert auch für Bogentext', () => {
    const d = createDesign('coasterRound');
    d.texts = [createTextBlock({ text: 'Annabell', fontId: 'pacifico', op: 'cut', curve: 'top' })];
    const t = compileDesign(d, fonts).texts[0]!;
    expect(crossings(t.path)).toBe(0);
    expect(subpaths(t.path).length).toBeGreaterThan(0);
  });
});

describe('Serienfunktion', () => {
  const ws = WORKSPACES.laser;

  it('liest die Namensliste zeilenweise', () => {
    expect(parseNames(' Anna \r\n\n  Björn\n\t\nJörg ')).toEqual(['Anna', 'Björn', 'Jörg']);
    expect(parseNames('')).toEqual([]);
  });

  it('ein Teil je Name, zeilenweise im Raster, mit Abstand und Rand', () => {
    const d = createDesign('keychain');
    d.series = { names: Array.from({ length: 14 }, (_, i) => `Name ${i + 1}`).join('\n'), blockId: null, gap: 3, margin: 5 };
    const s = compileSeries(d, fonts, ws);
    expect(s.message).toBeNull();
    // 60 × 22 mm: (426 − 10 + 3) / 63 = 6 Spalten, (320 − 10 + 3) / 25 = 12 Zeilen
    expect([s.cols, s.rows, s.perSheet]).toEqual([6, 12, 72]);
    expect(s.sheets.length).toBe(1);
    const items = s.sheets[0]!.items;
    expect(items.map((i) => i.name)).toEqual(parseNames(d.series.names));
    expect([items[0]!.x, items[0]!.y]).toEqual([5, 5]);
    expect([items[1]!.x, items[1]!.y]).toEqual([68, 5]);
    expect([items[6]!.x, items[6]!.y]).toEqual([5, 30]);
    for (const it of items) {
      expect(it.x).toBeGreaterThanOrEqual(5);
      expect(it.y).toBeGreaterThanOrEqual(5);
      expect(it.x + it.compiled.size.w).toBeLessThanOrEqual(ws.width - 5 + 1e-9);
      expect(it.y + it.compiled.size.h).toBeLessThanOrEqual(ws.height - 5 + 1e-9);
    }
    // Teile überlappen sich nicht
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i]!;
        const b = items[j]!;
        const apart = Math.abs(a.x - b.x) >= 60 + 3 - 1e-9 || Math.abs(a.y - b.y) >= 22 + 3 - 1e-9;
        expect(apart).toBe(true);
      }
    }
  });

  it('jeder Name wird einzeln eingepasst; der übrige Entwurf bleibt gleich', () => {
    const d = createDesign('keychain');
    d.texts.push(createTextBlock({ text: '2026', autoFit: false, size: 2, y: 8 }));
    d.series = { names: 'Bo\nMaximiliane-Sophie', blockId: d.texts[0]!.id, gap: 3, margin: 5 };
    const s = compileSeries(d, fonts, ws);
    const [a, b] = s.sheets[0]!.items;
    expect(a!.compiled.texts[0]!.size).toBeGreaterThan(b!.compiled.texts[0]!.size * 2);
    expect(a!.compiled.texts[1]!.path).toEqual(b!.compiled.texts[1]!.path);
    expect(a!.compiled.outline).toBe(b!.compiled.outline);
    // anderer Zielblock
    d.series.blockId = d.texts[1]!.id;
    const s2 = compileSeries(d, fonts, ws);
    expect(s2.sheets[0]!.items[0]!.compiled.texts[0]!.path).toEqual(s2.sheets[0]!.items[1]!.compiled.texts[0]!.path);
  });

  it('verteilt auf mehrere Bögen, wenn eine Arbeitsfläche nicht reicht', () => {
    const d = createDesign('coasterRound');
    d.part.frame.style = 'none';
    d.series = { names: Array.from({ length: 30 }, (_, i) => `N${i}`).join('\n'), blockId: null, gap: 3, margin: 5 };
    const s = compileSeries(d, fonts, ws);
    // 90 mm: (416 + 3) / 93 = 4 Spalten, (310 + 3) / 93 = 3 Zeilen
    expect([s.cols, s.rows]).toEqual([4, 3]);
    expect(s.sheets.map((sh) => sh.items.length)).toEqual([12, 12, 6]);
    expect(s.sheets[1]!.items[0]!.x).toBe(5);
    const print = compileSeries(d, fonts, WORKSPACES.print);
    // Druckmodul 300 × 284 mm: (290 + 3) / 93 = 3 Spalten, (274 + 3) / 93 = 2 Zeilen
    expect([print.cols, print.rows]).toEqual([3, 2]);
  });

  it('meldet verständlich, wenn nichts entstehen kann', () => {
    const d = createDesign('sign');
    expect(compileSeries(d, fonts, ws).message).toMatch(/keine Namen/);
    d.series.names = 'Anna';
    d.part.width = 426;
    d.series.margin = 5;
    expect(compileSeries(d, fonts, ws).message).toMatch(/passt .* nicht auf die Arbeitsfläche/);
    d.series.margin = 0;
    expect(compileSeries(d, fonts, ws).sheets.length).toBe(1);
    d.texts = [];
    expect(compileSeries(d, fonts, ws).message).toMatch(/keinen Textblock/);
  });

  it('begrenzt sehr lange Listen', () => {
    const d = createDesign('keychain');
    d.series.names = Array.from({ length: 520 }, (_, i) => `N${i}`).join('\n');
    const s = compileSeries(d, fonts, ws);
    expect(s.names.length).toBe(500);
    expect(s.truncated).toBe(true);
    expect(s.sheets.length).toBe(Math.ceil(500 / 72));
  });

  it('Bogen-Export: Regeln wie beim Einzelteil, Maße und Lage exakt', () => {
    const d = createDesign('keychain');
    d.part.frame.style = 'double';
    d.series = { names: 'Anna\nBjörn\nCäcilie\nDörte\nEmil\nFrüh\nGünther', blockId: null, gap: 4, margin: 5 };
    const s = compileSeries(d, fonts, ws);
    const sheet = s.sheets[0]!;
    const out = buildSvg(sheet.items.map((i) => ({ compiled: i.compiled, dx: i.x, dy: i.y })));
    const svg = parseSvg(out.svg);
    expect(out.svg).not.toMatch(/<text|transform|<g\b|<use|clipPath|<style/i);
    expect(new Set(svg.tags)).toEqual(new Set(['svg', 'path']));
    // 6 Spalten: Breite 6·60 + 5·4, Höhe 2·22 + 4
    expect(out.width).toBeCloseTo(380, 2);
    expect(out.height).toBeCloseTo(48, 2);
    expect(svg.width).toBe('380mm');
    expect(svg.height).toBe('48mm');

    const kinds = svg.paths.map((p) => (p.fill === '#000000' ? 'E' : p.stroke === '#0000FF' ? 'S' : 'C')).join('');
    expect(kinds).toMatch(/^E{7}S{14}C{14}$/); // je Teil 1 Gravur, 2 Rahmenlinien, Loch + Außenkontur

    const cuts = svg.paths.filter((p) => p.stroke === '#FF0000');
    const outlines = cuts.filter((c) => bbox(c.path).maxX - bbox(c.path).minX > 20);
    expect(outlines.length).toBe(7);
    outlines.forEach((o) => {
      const b = bbox(o.path);
      expect(Math.abs(b.maxX - b.minX - 60)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(b.maxY - b.minY - 22)).toBeLessThanOrEqual(0.01);
    });
    const lefts = outlines.map((o) => +bbox(o.path).minX.toFixed(3)).sort((a, b) => a - b);
    expect(lefts).toEqual([0, 0, 64, 128, 192, 256, 320]);
    // alle Löcher stehen vor allen Außenkonturen
    expect(cuts.slice(0, 7).every((c) => bbox(c.path).maxX - bbox(c.path).minX < 20)).toBe(true);
    const all = unionOf(svg.paths.map((p) => p.path));
    expect(all.minX).toBeGreaterThanOrEqual(-0.001);
    expect(all.minY).toBeGreaterThanOrEqual(-0.001);
    // jede Gravur liegt in ihrem eigenen Teil
    const engr = svg.paths.filter((p) => p.fill === '#000000');
    engr.forEach((e) => {
      const b = bbox(e.path);
      expect(outlines.some((o) => {
        const ob = bbox(o.path);
        return b.minX >= ob.minX && b.maxX <= ob.maxX && b.minY >= ob.minY && b.maxY <= ob.maxY;
      })).toBe(true);
    });
  });
});
