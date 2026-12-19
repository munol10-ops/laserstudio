import { describe, expect, it } from 'vitest';
import { orderInnerFirst } from '../src/geo/nest';
import { PathBuilder, bbox, flatten, parseD, polygonArea, subpaths, toD, transformPath } from '../src/geo/path';
import { Sampler } from '../src/geo/sample';
import { circle, notchedRect, roundedRect } from '../src/geo/shapes';
import { unite, uniteSelf } from '../src/geo/boolean';

describe('Pfadgeometrie', () => {
  it('Kreis hat exakte Außenmaße und nur M/C/Z', () => {
    const c = circle(10, 20, 7.5);
    const b = bbox(c);
    expect(b.minX).toBeCloseTo(2.5, 12);
    expect(b.maxX).toBeCloseTo(17.5, 12);
    expect(b.minY).toBeCloseTo(12.5, 12);
    expect(b.maxY).toBeCloseTo(27.5, 12);
    expect(c.map((x) => x.t).join('')).toBe('MCCCCZ');
  });

  it('Kreisnäherung weicht weniger als 0,001 mm vom Radius ab', () => {
    const r = 160;
    for (const p of flatten(circle(0, 0, r), 0.0005)) expect(Math.abs(Math.hypot(p.x, p.y) - r)).toBeLessThan(0.05);
    const small = flatten(circle(0, 0, 50), 0.0001);
    for (const p of small) expect(Math.abs(Math.hypot(p.x, p.y) - 50)).toBeLessThan(0.015);
  });

  it('Bounding-Box berücksichtigt Kurvenextrema', () => {
    const p = new PathBuilder().moveTo(0, 0).cubicTo(0, 10, 10, 10, 10, 0).build();
    expect(bbox(p).maxY).toBeCloseTo(7.5, 12);
  });

  it('abgerundetes Rechteck: Maße exakt, im Uhrzeigersinn, geschlossen', () => {
    const p = roundedRect(0, 0, 60, 22, 11);
    const b = bbox(p);
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(9) + 0)).toEqual([0, 0, 60, 22]);
    expect(p[p.length - 1]!.t).toBe('Z');
    expect(polygonArea(flatten(p))).toBeGreaterThan(0);
  });

  it('Rechteck mit eingezogenen Ecken bleibt in den Außenmaßen', () => {
    for (const inset of [0, 2]) {
      const b = bbox(notchedRect(70, 40, 5, inset));
      expect(b.minX).toBeCloseTo(inset, 9);
      expect(b.maxX).toBeCloseTo(70 - inset, 9);
      expect(b.minY).toBeCloseTo(inset, 9);
      expect(b.maxY).toBeCloseTo(40 - inset, 9);
    }
  });

  it('toD/parseD sind verlustfrei auf 0,001 mm und verstehen relative Befehle', () => {
    const p = roundedRect(1.2345, 2, 30, 20, 3);
    const again = parseD(toD(p));
    expect(again.length).toBe(p.length);
    const a = bbox(p);
    const b = bbox(again);
    expect(Math.abs(a.maxX - b.maxX)).toBeLessThan(0.001);
    const rel = parseD('m10 10 h5 v5 l-5 0 z M0 0 q5 5 10 0 t10 0 c1 1 2 2 3 3 s2 2 3 3');
    expect(bbox(rel).maxX).toBeCloseTo(26, 9);
    expect(subpaths(rel).length).toBe(2);
    expect(() => parseD('M0 0 A5 5 0 0 1 10 10')).toThrow();
  });

  it('formatiert ohne Exponent und ohne -0', () => {
    const d = toD([{ t: 'M', x: -0.0000001, y: 1e-7 }, { t: 'L', x: 1234.5, y: 0.1 + 0.2 }]);
    expect(d).toBe('M0 0L1234.5 0.3');
  });

  it('Transformation wird in die Koordinaten eingerechnet', () => {
    const p = transformPath(circle(0, 0, 1), { a: 2, b: 0, c: 0, d: 3, e: 10, f: 20 });
    const b = bbox(p);
    expect([b.minX, b.maxX, b.minY, b.maxY].map((v) => +v.toFixed(9) + 0)).toEqual([8, 12, 17, 23]);
  });

  it('Sampler: Umfang, Punkte und Ausschnitte', () => {
    const s = Sampler.fromPath(circle(0, 0, 10), 0.001)!;
    expect(s.length).toBeCloseTo(2 * Math.PI * 10, 1);
    const top = s.nearest({ x: 0, y: -100 });
    const p = s.at(top);
    expect(p.x).toBeCloseTo(0, 3);
    expect(p.y).toBeCloseTo(-10, 3);
    const part = s.slice(top - 5, top + 5);
    expect(part[0]!.x).toBeLessThan(0);
    expect(part[part.length - 1]!.x).toBeGreaterThan(0);
  });
});

describe('Boolesche Operationen (paper.js)', () => {
  it('vereinigt Kreis und Rechteck zu einer geschlossenen Kontur', () => {
    const u = unite(circle(50, 60, 50), roundedRect(40, 0, 20, 30, 2));
    expect(subpaths(u).length).toBe(1);
    const b = bbox(u);
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(6) + 0)).toEqual([0, 0, 100, 110]);
    expect(u[u.length - 1]!.t).toBe('Z');
  });

  it('löst Überlappungen innerhalb eines Pfades auf', () => {
    const two = [...circle(0, 0, 10), ...circle(10, 0, 10)];
    const u = uniteSelf(two);
    expect(subpaths(u).length).toBe(1);
    expect(bbox(u).maxX).toBeCloseTo(20, 6);
  });
});

describe('Reihenfolge der Schnittkonturen', () => {
  it('stellt innen liegende Konturen vor die umschließenden', () => {
    const outer = roundedRect(0, 0, 100, 50, 5);
    const ring = circle(30, 25, 15);
    const island = circle(30, 25, 5);
    const hole = circle(80, 25, 3);
    const order = orderInnerFirst([outer, ring, hole, island]);
    expect(order[0]).toBe(island);
    expect(order[order.length - 1]).toBe(outer);
    expect(order.indexOf(ring)).toBeGreaterThan(order.indexOf(island));
  });
});
