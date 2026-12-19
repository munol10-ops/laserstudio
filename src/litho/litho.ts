/**
 * Lithophanie: Bild -> Dickenkarte -> wasserdichtes Dreiecksnetz (binäres STL) für den 3D-Druck.
 * Dunkle Bildstellen werden dick, helle dünn; von hinten beleuchtet entsteht das Bild.
 * Alle Längen in mm. Dieses Modul ist frei von Browser-APIs (im Test ohne DOM lauffähig).
 */

export interface LithoParams {
  /** Breite des Bildes in mm (ohne Rahmen); die Höhe folgt aus dem Seitenverhältnis. */
  width: number;
  /** Dicke an der hellsten Stelle. */
  minThickness: number;
  /** Dicke an der dunkelsten Stelle. */
  maxThickness: number;
  /** Rasterweite: Abstand der Stützpunkte. */
  pitch: number;
  /** Tonwerte auf den vollen Bereich spreizen (1. bis 99. Perzentil). */
  autoLevels: boolean;
  /** Gamma der Mitteltöne: über 1 hellt auf (dünner), unter 1 dunkelt ab. */
  gamma: number;
  /** Negativ: helle Stellen dick. */
  invert: boolean;
  /** Seitenverkehrt, wenn von der glatten Rückseite aus betrachtet wird. */
  mirror: boolean;
  /** Rahmenbreite je Seite (0 = ohne). */
  border: number;
  borderThickness: number;
  /** Stehend exportieren (Druckrichtung): Breite = X, Höhe = Z, Dicke = Y. */
  upright: boolean;
}

export const DEFAULT_LITHO: LithoParams = {
  width: 100,
  minThickness: 0.8,
  maxThickness: 3,
  pitch: 0.2,
  autoLevels: true,
  gamma: 1,
  invert: false,
  mirror: false,
  border: 3,
  borderThickness: 3,
  upright: true,
};

export const LITHO_LIMITS = {
  width: [20, 300],
  minThickness: [0.4, 2],
  maxThickness: [1.2, 6],
  pitch: [0.1, 0.6],
  gamma: [0.4, 2.5],
  border: [0, 20],
  borderThickness: [0.4, 8],
} as const;

/** Obergrenze für den Export: 2 Mio. Dreiecke entsprechen 100 MB STL. */
export const MAX_TRIANGLES = 2_000_000;

export interface LithoPlan {
  /** Außenmaß einschließlich Rahmen. */
  outerW: number;
  outerH: number;
  /** Stützpunkte je Richtung (einschließlich Rahmen). */
  nx: number;
  ny: number;
  pitchX: number;
  pitchY: number;
  /** Rahmen in Rasterzellen. */
  bx: number;
  by: number;
  /** Stützpunkte, die aus dem Bild abgetastet werden. */
  imgCols: number;
  imgRows: number;
  triangles: number;
  bytes: number;
  tooLarge: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Werte auf die zulässigen Bereiche begrenzen; die dickste Stelle bleibt dicker als die dünnste. */
export function normalizeLitho(p: LithoParams): LithoParams {
  const L = LITHO_LIMITS;
  const num = (v: number, [lo, hi]: readonly [number, number], fallback: number) => (Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
  const minThickness = num(p.minThickness, L.minThickness, DEFAULT_LITHO.minThickness);
  const maxThickness = Math.max(minThickness + 0.4, num(p.maxThickness, L.maxThickness, DEFAULT_LITHO.maxThickness));
  return {
    ...p,
    width: num(p.width, L.width, DEFAULT_LITHO.width),
    minThickness,
    maxThickness,
    pitch: num(p.pitch, L.pitch, DEFAULT_LITHO.pitch),
    gamma: num(p.gamma, L.gamma, 1),
    border: num(p.border, L.border, 0),
    borderThickness: num(p.borderThickness, L.borderThickness, DEFAULT_LITHO.borderThickness),
  };
}

/**
 * Raster festlegen. `aspect` = Bildbreite / Bildhöhe. Das Außenmaß wird exakt eingehalten,
 * die Rasterweite dafür minimal angepasst. `pitch` kann für die Vorschau gröber gewählt werden.
 */
export function planLitho(params: LithoParams, aspect: number, pitch = params.pitch): LithoPlan {
  const p = normalizeLitho(params);
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const imgH = p.width / a;
  const outerW = p.width + 2 * p.border;
  const outerH = imgH + 2 * p.border;
  const cellsX = Math.max(2, Math.round(outerW / pitch));
  const cellsY = Math.max(2, Math.round(outerH / pitch));
  const pitchX = outerW / cellsX;
  const pitchY = outerH / cellsY;
  const maxBx = Math.floor((cellsX - 1) / 2);
  const maxBy = Math.floor((cellsY - 1) / 2);
  const bx = p.border > 0 ? clamp(Math.round(p.border / pitchX), 1, maxBx) : 0;
  const by = p.border > 0 ? clamp(Math.round(p.border / pitchY), 1, maxBy) : 0;
  const nx = cellsX + 1;
  const ny = cellsY + 1;
  const rim = 2 * cellsX + 2 * cellsY;
  const triangles = 2 * cellsX * cellsY + 3 * rim;
  return {
    outerW,
    outerH,
    nx,
    ny,
    pitchX,
    pitchY,
    bx,
    by,
    imgCols: nx - 2 * bx,
    imgRows: ny - 2 * by,
    triangles,
    bytes: 84 + 50 * triangles,
    tooLarge: triangles > MAX_TRIANGLES,
  };
}

/** Grenzen für die Tonwertspreizung: 1. und 99. Perzentil der Helligkeit. */
export function levelsOf(gray: Float32Array): { lo: number; hi: number } {
  if (gray.length === 0) return { lo: 0, hi: 1 };
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[clamp(Math.round(gray[i]! * 255), 0, 255)]!++;
  const cut = gray.length * 0.01;
  let lo = 0;
  let hi = 255;
  for (let acc = 0; lo < 255; lo++) {
    acc += hist[lo]!;
    if (acc > cut) break;
  }
  for (let acc = 0; hi > 0; hi--) {
    acc += hist[hi]!;
    if (acc > cut) break;
  }
  // Fast einfarbige Bilder nicht aufblasen (das würde nur Rauschen verstärken).
  if (hi - lo < 16) return { lo: 0, hi: 1 };
  return { lo: lo / 255, hi: hi / 255 };
}

/** Helligkeit (0 = schwarz, 1 = weiß) nach Spreizung, Gamma und Negativ. */
export function toneValue(v: number, params: LithoParams, levels: { lo: number; hi: number }): number {
  let t = clamp((v - levels.lo) / (levels.hi - levels.lo), 0, 1);
  if (params.gamma !== 1) t = Math.pow(t, 1 / params.gamma);
  return params.invert ? 1 - t : t;
}

export interface LithoGrid {
  plan: LithoPlan;
  /** Dicke je Stützpunkt, Zeile 0 = Bildoberkante. */
  t: Float32Array;
  maxT: number;
}

/**
 * Dickenkarte aus Helligkeitswerten. `gray` hat `plan.imgCols × plan.imgRows` Werte (0..1), Zeile 0 oben.
 * Die Kennlinie ist linear: Dicke = dünn + (dick − dünn) · (1 − Helligkeit).
 */
export function thicknessGrid(plan: LithoPlan, gray: Float32Array, params: LithoParams): LithoGrid {
  const p = normalizeLitho(params);
  const { nx, ny, bx, by, imgCols, imgRows } = plan;
  if (gray.length !== imgCols * imgRows) throw new Error(`Erwartet ${imgCols}×${imgRows} Helligkeitswerte, erhalten ${gray.length}.`);
  const levels = p.autoLevels ? levelsOf(gray) : { lo: 0, hi: 1 };
  const span = p.maxThickness - p.minThickness;
  const t = new Float32Array(nx * ny);
  let maxT = 0;
  for (let j = 0; j < ny; j++) {
    const row = j - by;
    for (let i = 0; i < nx; i++) {
      const col = i - bx;
      let v: number;
      if (row < 0 || row >= imgRows || col < 0 || col >= imgCols) {
        v = p.borderThickness;
      } else {
        const src = p.mirror ? imgCols - 1 - col : col;
        v = p.minThickness + span * (1 - toneValue(gray[row * imgCols + src]!, p, levels));
      }
      t[j * nx + i] = v;
      if (v > maxT) maxT = v;
    }
  }
  return { plan, t, maxT };
}

/** Umlaufende Randpunkte (Rasterindizes), gegen den Uhrzeigersinn von oben gesehen, Start unten links. */
function rimIndices(nx: number, ny: number): Int32Array {
  const out = new Int32Array(2 * (nx - 1) + 2 * (ny - 1));
  let k = 0;
  for (let i = 0; i < nx - 1; i++) out[k++] = (ny - 1) * nx + i;
  for (let j = ny - 1; j > 0; j--) out[k++] = j * nx + (nx - 1);
  for (let i = nx - 1; i > 0; i--) out[k++] = i;
  for (let j = 0; j < ny - 1; j++) out[k++] = j * nx;
  return out;
}

export interface StlResult {
  buffer: ArrayBuffer;
  triangles: number;
  /** Ausdehnung des Modells in Dateikoordinaten. */
  size: { x: number; y: number; z: number };
}

/**
 * Binäres STL: Reliefseite aus dem Raster, glatte Rückseite als Fächer, Seitenwände ringsum.
 * Jede Kante gehört zu genau zwei Dreiecken (geschlossener Körper), Normalen zeigen nach außen.
 */
export function buildStl(grid: LithoGrid, upright: boolean): StlResult {
  const { plan, t, maxT } = grid;
  const { nx, ny, pitchX, pitchY, outerW, outerH } = plan;
  const count = plan.triangles;
  const buffer = new ArrayBuffer(84 + 50 * count);
  const view = new DataView(buffer);
  const title = 'LaserStudio Lithophanie';
  for (let i = 0; i < title.length; i++) view.setUint8(i, title.charCodeAt(i));
  view.setUint32(80, count, true);

  // Liegend: x nach rechts, y nach oben (Zeile 0 = Oberkante), z = Dicke.
  const X = (i: number) => (i === nx - 1 ? outerW : i * pitchX);
  const Y = (j: number) => (j === 0 ? outerH : j === ny - 1 ? 0 : outerH - j * pitchY);

  let off = 84;
  let written = 0;
  const tri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => {
    if (upright) {
      // Drehung um +90° um die X-Achse, danach auf y >= 0 geschoben: Reliefseite zeigt nach vorn (−y).
      [ay, az] = [maxT - az, ay];
      [by, bz] = [maxT - bz, by];
      [cy, cz] = [maxT - cz, cy];
    }
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nxn = uy * vz - uz * vy;
    let nyn = uz * vx - ux * vz;
    let nzn = ux * vy - uy * vx;
    const len = Math.hypot(nxn, nyn, nzn) || 1;
    nxn /= len;
    nyn /= len;
    nzn /= len;
    view.setFloat32(off, nxn, true);
    view.setFloat32(off + 4, nyn, true);
    view.setFloat32(off + 8, nzn, true);
    view.setFloat32(off + 12, ax, true);
    view.setFloat32(off + 16, ay, true);
    view.setFloat32(off + 20, az, true);
    view.setFloat32(off + 24, bx, true);
    view.setFloat32(off + 28, by, true);
    view.setFloat32(off + 32, bz, true);
    view.setFloat32(off + 36, cx, true);
    view.setFloat32(off + 40, cy, true);
    view.setFloat32(off + 44, cz, true);
    off += 50;
    written++;
  };

  // Reliefseite (Normalen +z).
  for (let j = 0; j < ny - 1; j++) {
    const y0 = Y(j);
    const y1 = Y(j + 1);
    for (let i = 0; i < nx - 1; i++) {
      const x0 = X(i);
      const x1 = X(i + 1);
      const a = t[j * nx + i]!;
      const b = t[j * nx + i + 1]!;
      const c = t[(j + 1) * nx + i + 1]!;
      const d = t[(j + 1) * nx + i]!;
      tri(x0, y0, a, x0, y1, d, x1, y1, c);
      tri(x0, y0, a, x1, y1, c, x1, y0, b);
    }
  }

  // Rückseite (z = 0, Normalen −z) als Fächer und Seitenwände.
  const rim = rimIndices(nx, ny);
  const cx = outerW / 2;
  const cy = outerH / 2;
  for (let k = 0; k < rim.length; k++) {
    const p = rim[k]!;
    const q = rim[(k + 1) % rim.length]!;
    const px = X(p % nx);
    const py = Y(Math.floor(p / nx));
    const qx = X(q % nx);
    const qy = Y(Math.floor(q / nx));
    tri(cx, cy, 0, qx, qy, 0, px, py, 0);
    tri(px, py, 0, qx, qy, 0, qx, qy, t[q]!);
    tri(px, py, 0, qx, qy, t[q]!, px, py, t[p]!);
  }

  if (written !== count) throw new Error(`STL: ${written} statt ${count} Dreiecke geschrieben.`);
  return { buffer, triangles: count, size: upright ? { x: outerW, y: maxT, z: outerH } : { x: outerW, y: outerH, z: maxT } };
}

/** Volumen des Körpers in mm³ (für die Materialschätzung): Summe der Rasterprismen. */
export function volumeOf(grid: LithoGrid): number {
  const { plan, t } = grid;
  const { nx, ny } = plan;
  let sum = 0;
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      sum += (t[j * nx + i]! + t[j * nx + i + 1]! + t[(j + 1) * nx + i]! + t[(j + 1) * nx + i + 1]!) / 4;
    }
  }
  return sum * plan.pitchX * plan.pitchY;
}

export type PreviewMode = 'light' | 'relief';

/**
 * Vorschau als RGBA-Bild (ein Pixel je Stützpunkt).
 * `light`: schematische Durchlicht-Ansicht – dünn = hell, linear zur Dicke (kein Materialmodell).
 * `relief`: unbeleuchtete Oberfläche mit Streiflicht von links oben.
 */
export function renderPreview(grid: LithoGrid, params: LithoParams, mode: PreviewMode): Uint8ClampedArray {
  const p = normalizeLitho(params);
  const { plan, t } = grid;
  const { nx, ny, pitchX, pitchY } = plan;
  const out = new Uint8ClampedArray(nx * ny * 4);
  const span = p.maxThickness - p.minThickness;
  const at = (i: number, j: number) => t[clamp(j, 0, ny - 1) * nx + clamp(i, 0, nx - 1)]!;
  // Lichtrichtung (von links oben vorn), normiert.
  const lx = -0.48;
  const ly = -0.56;
  const lz = 0.675;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const o = (j * nx + i) * 4;
      if (mode === 'light') {
        const b = clamp(1 - (at(i, j) - p.minThickness) / span, 0, 1);
        out[o] = 22 + 233 * b;
        out[o + 1] = 16 + 226 * b;
        out[o + 2] = 10 + 200 * b;
      } else {
        const gx = (at(i + 1, j) - at(i - 1, j)) / (2 * pitchX);
        const gy = (at(i, j + 1) - at(i, j - 1)) / (2 * pitchY);
        const len = Math.hypot(gx, gy, 1);
        const s = 0.22 + 0.78 * Math.max(0, (-gx * lx - gy * ly + lz) / len);
        out[o] = 236 * s;
        out[o + 1] = 232 * s;
        out[o + 2] = 222 * s;
      }
      out[o + 3] = 255;
    }
  }
  return out;
}
