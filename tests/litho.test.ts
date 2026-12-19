import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LITHO,
  MAX_TRIANGLES,
  buildStl,
  levelsOf,
  normalizeLitho,
  planLitho,
  renderPreview,
  thicknessGrid,
  toneValue,
  volumeOf,
  type LithoParams,
} from '../src/litho/litho';

const P = (over: Partial<LithoParams> = {}): LithoParams => ({ ...DEFAULT_LITHO, autoLevels: false, ...over });

/** Verlauf von links schwarz nach rechts weiß, mit leichter Zeilenabhängigkeit. */
function ramp(cols: number, rows: number): Float32Array {
  const g = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) g[j * cols + i] = Math.min(1, (i / (cols - 1)) * (0.8 + (0.2 * j) / Math.max(1, rows - 1)));
  return g;
}

interface Mesh {
  count: number;
  tris: number[][]; // je Dreieck 9 Koordinaten
  normals: number[][];
}

function readStl(buffer: ArrayBuffer): Mesh {
  const view = new DataView(buffer);
  const count = view.getUint32(80, true);
  const tris: number[][] = [];
  const normals: number[][] = [];
  for (let k = 0; k < count; k++) {
    const off = 84 + 50 * k;
    const f = (i: number) => view.getFloat32(off + 4 * i, true);
    normals.push([f(0), f(1), f(2)]);
    tris.push([f(3), f(4), f(5), f(6), f(7), f(8), f(9), f(10), f(11)]);
  }
  return { count, tris, normals };
}

function bounds(m: Mesh) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const t of m.tris) for (let i = 0; i < 9; i++) {
    min[i % 3] = Math.min(min[i % 3]!, t[i]!);
    max[i % 3] = Math.max(max[i % 3]!, t[i]!);
  }
  return { min, max };
}

/** Vorzeichenbehaftetes Volumen: positiv, wenn alle Normalen nach außen zeigen. */
function signedVolume(m: Mesh): number {
  let v = 0;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of m.tris as [number, number, number, number, number, number, number, number, number][]) {
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
}

/** Jede gerichtete Kante kommt genau einmal vor und hat genau eine Gegenkante. */
function openEdges(m: Mesh): number {
  const key = (t: number[], i: number) => `${t[3 * i]},${t[3 * i + 1]},${t[3 * i + 2]}`;
  const edges = new Map<string, number>();
  for (const t of m.tris) {
    for (let i = 0; i < 3; i++) {
      const e = `${key(t, i)}>${key(t, (i + 1) % 3)}`;
      edges.set(e, (edges.get(e) ?? 0) + 1);
    }
  }
  let bad = 0;
  for (const [e, n] of edges) {
    const [a, b] = e.split('>');
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1) bad++;
  }
  return bad;
}

describe('Lithophanie: Raster', () => {
  it('hält das Außenmaß exakt ein und leitet die Höhe aus dem Seitenverhältnis ab', () => {
    const plan = planLitho(P({ width: 100, border: 3, pitch: 0.2 }), 4 / 3);
    expect(plan.outerW).toBeCloseTo(106, 9);
    expect(plan.outerH).toBeCloseTo(81, 9);
    expect((plan.nx - 1) * plan.pitchX).toBeCloseTo(106, 9);
    expect((plan.ny - 1) * plan.pitchY).toBeCloseTo(81, 9);
    expect(Math.abs(plan.pitchX - 0.2)).toBeLessThan(0.01);
    expect(plan.imgCols).toBe(plan.nx - 2 * plan.bx);
    expect(plan.bx).toBe(15);
    expect(plan.bytes).toBe(84 + 50 * plan.triangles);
    expect(plan.tooLarge).toBe(false);
  });

  it('ohne Rahmen reicht das Bild bis zum Rand', () => {
    const plan = planLitho(P({ border: 0 }), 1);
    expect(plan.bx).toBe(0);
    expect(plan.imgCols).toBe(plan.nx);
    expect(plan.outerW).toBe(100);
  });

  it('meldet zu große Netze statt sie zu erzeugen', () => {
    const plan = planLitho(P({ width: 300, pitch: 0.1, border: 0 }), 1);
    expect(plan.triangles).toBeGreaterThan(MAX_TRIANGLES);
    expect(plan.tooLarge).toBe(true);
  });

  it('begrenzt unzulässige Eingaben', () => {
    const n = normalizeLitho(P({ width: 5000, minThickness: 3, maxThickness: 1, pitch: 0, gamma: NaN }));
    expect(n.width).toBe(300);
    expect(n.minThickness).toBe(2);
    expect(n.maxThickness).toBeGreaterThan(n.minThickness);
    expect(n.pitch).toBe(0.1);
    expect(n.gamma).toBe(1);
  });
});

describe('Lithophanie: Tonwerte und Dicke', () => {
  it('schwarz wird dick, weiß dünn, dazwischen linear', () => {
    const params = P({ border: 0, minThickness: 0.8, maxThickness: 3 });
    const plan = planLitho(params, 2, 10);
    const gray = new Float32Array(plan.imgCols * plan.imgRows).fill(0.5);
    gray[0] = 0;
    gray[1] = 1;
    const grid = thicknessGrid(plan, gray, params);
    expect(grid.t[0]).toBeCloseTo(3, 6);
    expect(grid.t[1]).toBeCloseTo(0.8, 6);
    expect(grid.t[2]).toBeCloseTo(1.9, 6);
    expect(grid.maxT).toBeCloseTo(3, 6);
  });

  it('Negativ kehrt die Zuordnung um, Gamma über 1 macht Mitteltöne dünner', () => {
    const lv = { lo: 0, hi: 1 };
    expect(toneValue(0.2, P({ invert: true }), lv)).toBeCloseTo(0.8, 9);
    expect(toneValue(0.5, P({ gamma: 2 }), lv)).toBeGreaterThan(0.5);
    expect(toneValue(0.5, P({ gamma: 0.5 }), lv)).toBeLessThan(0.5);
    expect(toneValue(0, P({ gamma: 2 }), lv)).toBe(0);
    expect(toneValue(1, P({ gamma: 2 }), lv)).toBe(1);
  });

  it('spreizt flaue Bilder auf den vollen Dickenbereich, einfarbige nicht', () => {
    const flat = new Float32Array(1000);
    for (let i = 0; i < flat.length; i++) flat[i] = 0.3 + (0.4 * i) / (flat.length - 1);
    const lv = levelsOf(flat);
    expect(lv.lo).toBeGreaterThan(0.28);
    expect(lv.lo).toBeLessThan(0.33);
    expect(lv.hi).toBeGreaterThan(0.67);
    expect(lv.hi).toBeLessThan(0.72);
    expect(levelsOf(new Float32Array(100).fill(0.5))).toEqual({ lo: 0, hi: 1 });

    const params = P({ border: 0, autoLevels: true });
    const plan = planLitho(params, 1, 2);
    const gray = new Float32Array(plan.imgCols * plan.imgRows);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.3 + (0.4 * i) / (gray.length - 1);
    const grid = thicknessGrid(plan, gray, params);
    expect(Math.max(...grid.t)).toBeCloseTo(3, 5);
    expect(Math.min(...grid.t)).toBeCloseTo(0.8, 5);
  });

  it('Rahmenpunkte erhalten die Rahmendicke, Spiegeln vertauscht die Spalten', () => {
    const params = P({ width: 20, border: 4, borderThickness: 4.5, pitch: 2 });
    const plan = planLitho(params, 1);
    const gray = ramp(plan.imgCols, plan.imgRows);
    const a = thicknessGrid(plan, gray, params);
    const b = thicknessGrid(plan, gray, { ...params, mirror: true });
    const { nx, ny, bx, by } = plan;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const inside = i >= bx && i < nx - bx && j >= by && j < ny - by;
      if (!inside) expect(a.t[j * nx + i]).toBeCloseTo(4.5, 6);
      else expect(a.t[j * nx + i]).toBeCloseTo(b.t[j * nx + (nx - 1 - i)]!, 6);
    }
    expect(a.t[by * nx + bx]!).toBeGreaterThan(a.t[by * nx + nx - 1 - bx]!);
    expect(a.maxT).toBeCloseTo(4.5, 6);
  });

  it('lehnt eine falsche Anzahl Helligkeitswerte ab', () => {
    const plan = planLitho(P(), 1, 5);
    expect(() => thicknessGrid(plan, new Float32Array(3), P())).toThrow();
  });
});

describe('Lithophanie: STL', () => {
  const params = P({ width: 24, border: 2, borderThickness: 3.5, pitch: 2, minThickness: 0.8, maxThickness: 3 });
  const plan = planLitho(params, 1.5);
  const grid = thicknessGrid(plan, ramp(plan.imgCols, plan.imgRows), params);

  for (const upright of [false, true]) {
    it(`${upright ? 'stehend' : 'liegend'}: geschlossen, Normalen außen, Maße stimmen`, () => {
      const stl = buildStl(grid, upright);
      expect(stl.buffer.byteLength).toBe(84 + 50 * plan.triangles);
      const m = readStl(stl.buffer);
      expect(m.count).toBe(plan.triangles);
      expect(openEdges(m)).toBe(0);

      const { min, max } = bounds(m);
      const size = [stl.size.x, stl.size.y, stl.size.z];
      const want = upright ? [28, 3.5, 20] : [28, 20, 3.5];
      for (let i = 0; i < 3; i++) {
        expect(Math.abs(min[i]!)).toBeLessThan(0.01);
        expect(Math.abs(max[i]! - want[i]!)).toBeLessThan(0.01);
        expect(Math.abs(size[i]! - want[i]!)).toBeLessThan(0.01);
      }

      const vol = signedVolume(m);
      expect(vol).toBeGreaterThan(0);
      // Die Dreieckszerlegung weicht je Zelle leicht vom Mittelwert der vier Ecken ab.
      expect(Math.abs(vol - volumeOf(grid)) / vol).toBeLessThan(0.02);

      for (let k = 0; k < m.count; k++) {
        const [nx, ny, nz] = m.normals[k] as [number, number, number];
        expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 4);
      }
    });
  }

  it('gleichmäßige Dicke ergibt einen Quader mit exaktem Volumen', () => {
    const p2 = P({ width: 30, border: 0, pitch: 3, minThickness: 1, maxThickness: 2 });
    const pl = planLitho(p2, 3);
    const g = thicknessGrid(pl, new Float32Array(pl.imgCols * pl.imgRows).fill(0), p2);
    const m = readStl(buildStl(g, false).buffer);
    expect(signedVolume(m)).toBeCloseTo(30 * 10 * 2, 2);
    expect(volumeOf(g)).toBeCloseTo(600, 4);
    expect(openEdges(m)).toBe(0);
  });

  it('die Reliefseite zeigt stehend nach vorn (−y), die Rückseite ist eben', () => {
    const m = readStl(buildStl(grid, true).buffer);
    let front = 0;
    let back = 0;
    for (let k = 0; k < m.count; k++) {
      const t = m.tris[k]!;
      const ny = m.normals[k]![1]!;
      const flatBack = [1, 4, 7].every((i) => Math.abs(t[i]! - grid.maxT) < 1e-5);
      if (flatBack && ny > 0.99) back++;
      if (ny < -0.2) front++;
    }
    expect(back).toBe(2 * (plan.nx - 1) + 2 * (plan.ny - 1));
    expect(front).toBeGreaterThan((plan.nx - 1) * (plan.ny - 1));
  });
});

describe('Lithophanie: Vorschau', () => {
  it('Durchlicht: dünn ist hell, dick ist dunkel', () => {
    const params = P({ border: 0 });
    const plan = planLitho(params, 1, 20);
    const gray = new Float32Array(plan.imgCols * plan.imgRows).fill(1);
    gray[0] = 0;
    const px = renderPreview(thicknessGrid(plan, gray, params), params, 'light');
    expect(px.length).toBe(plan.nx * plan.ny * 4);
    expect(px[0]!).toBeLessThan(40);
    expect(px[4]!).toBeGreaterThan(240);
    expect(px[3]).toBe(255);
  });

  it('Relief: ebene Fläche gleichmäßig, Flanken zum Licht heller als abgewandte', () => {
    const params = P({ border: 0, pitch: 1 });
    const plan = planLitho(params, 1, 1);
    const gray = new Float32Array(plan.imgCols * plan.imgRows).fill(1);
    const mid = Math.floor(plan.ny / 2);
    for (let i = 40; i < 60; i++) for (let j = mid - 10; j < mid + 10; j++) gray[j * plan.imgCols + i] = 0; // erhabener Block
    const px = renderPreview(thicknessGrid(plan, gray, params), params, 'relief');
    const at = (i: number, j: number) => px[(j * plan.nx + i) * 4]!;
    expect(at(10, 10)).toBe(at(20, 80));
    expect(at(40, mid)).toBeGreaterThan(at(10, 10)); // linke Flanke, dem Licht zugewandt
    expect(at(59, mid)).toBeLessThan(at(10, 10)); // rechte Flanke im Schatten
  });
});
