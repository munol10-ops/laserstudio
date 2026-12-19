// Interne Pfaddarstellung: ausschließlich absolute M/L/C/Z-Befehle in Millimetern.
// Bögen und quadratische Kurven werden beim Aufbau in kubische Béziers umgerechnet,
// damit Transformationen direkt in die Koordinaten eingerechnet werden können.

export interface Pt {
  x: number;
  y: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type Cmd =
  | { t: 'M'; x: number; y: number }
  | { t: 'L'; x: number; y: number }
  | { t: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { t: 'Z' };

export type Path = Cmd[];

const EPS = 1e-9;

/** Rundet numerisches Rauschen (z. B. cos(90°) = 6e-17) auf exakte Werte. */
function snap(v: number): number {
  const r = Math.round(v);
  return Math.abs(v - r) < 1e-12 ? r : v;
}

export class PathBuilder {
  readonly cmds: Path = [];
  private cx = 0;
  private cy = 0;
  private open = false;

  moveTo(x: number, y: number): this {
    this.cmds.push({ t: 'M', x, y });
    this.cx = x;
    this.cy = y;
    this.open = true;
    return this;
  }

  lineTo(x: number, y: number): this {
    if (!this.open) return this.moveTo(x, y);
    if (Math.abs(x - this.cx) < EPS && Math.abs(y - this.cy) < EPS) return this;
    this.cmds.push({ t: 'L', x, y });
    this.cx = x;
    this.cy = y;
    return this;
  }

  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.cmds.push({ t: 'C', x1, y1, x2, y2, x, y });
    this.cx = x;
    this.cy = y;
    return this;
  }

  quadTo(qx: number, qy: number, x: number, y: number): this {
    const x1 = this.cx + (2 / 3) * (qx - this.cx);
    const y1 = this.cy + (2 / 3) * (qy - this.cy);
    const x2 = x + (2 / 3) * (qx - x);
    const y2 = y + (2 / 3) * (qy - y);
    return this.cubicTo(x1, y1, x2, y2, x, y);
  }

  /**
   * Ellipsenbogen um (cx, cy) von Winkel a0 nach a1 (Bogenmaß; in SVG-Koordinaten
   * mit y nach unten läuft ein wachsender Winkel im Uhrzeigersinn). Der Bogen wird
   * an Vielfachen von 90° geteilt: Die Extrempunkte liegen dadurch exakt auf
   * Segmentenden, die Außenmaße stimmen ohne Näherungsfehler.
   */
  arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): this {
    const pt = (a: number): Pt => ({
      x: cx + rx * snap(Math.cos(a)),
      y: cy + ry * snap(Math.sin(a)),
    });
    const start = pt(a0);
    this.lineTo(start.x, start.y);
    const sweep = a1 - a0;
    if (Math.abs(sweep) < EPS) return this;
    const dir = sweep > 0 ? 1 : -1;
    const stops: number[] = [a0];
    const q = Math.PI / 2;
    let k = dir > 0 ? Math.floor(a0 / q + 1e-9) + 1 : Math.ceil(a0 / q - 1e-9) - 1;
    for (;;) {
      const a = k * q;
      if (dir > 0 ? a >= a1 - 1e-9 : a <= a1 + 1e-9) break;
      if (Math.abs(a - a0) > 1e-9) stops.push(a);
      k += dir;
    }
    stops.push(a1);
    for (let i = 0; i < stops.length - 1; i++) {
      const t0 = stops[i]!;
      const t1 = stops[i + 1]!;
      const kappa = (4 / 3) * Math.tan((t1 - t0) / 4);
      const c0 = snap(Math.cos(t0));
      const s0 = snap(Math.sin(t0));
      const c1 = snap(Math.cos(t1));
      const s1 = snap(Math.sin(t1));
      this.cubicTo(
        cx + rx * (c0 - kappa * s0),
        cy + ry * (s0 + kappa * c0),
        cx + rx * (c1 + kappa * s1),
        cy + ry * (s1 - kappa * c1),
        cx + rx * c1,
        cy + ry * s1,
      );
    }
    return this;
  }

  close(): this {
    if (this.open) {
      this.cmds.push({ t: 'Z' });
      this.open = false;
    }
    return this;
  }

  build(): Path {
    return this.cmds;
  }
}

export function emptyBBox(): BBox {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

export function isEmptyBBox(b: BBox): boolean {
  return !(b.maxX >= b.minX && b.maxY >= b.minY);
}

export function unionBBox(a: BBox, b: BBox): BBox {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
  // Ableitung: 3(1-t)²(p1-p0) + 6(1-t)t(p2-p1) + 3t²(p3-p2) = 0
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const ts: number[] = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) ts.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      ts.push((-b + s) / (2 * a), (-b - s) / (2 * a));
    }
  }
  return ts.filter((t) => t > 0 && t < 1);
}

function cubicAt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const m = 1 - t;
  return m * m * m * p0 + 3 * m * m * t * p1 + 3 * m * t * t * p2 + t * t * t * p3;
}

/** Exakte Bounding-Box (inklusive Kurvenextrema). */
export function bbox(path: Path): BBox {
  const b = emptyBBox();
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const add = (px: number, py: number) => {
    if (px < b.minX) b.minX = px;
    if (px > b.maxX) b.maxX = px;
    if (py < b.minY) b.minY = py;
    if (py > b.maxY) b.maxY = py;
  };
  for (const c of path) {
    switch (c.t) {
      case 'M':
        add(c.x, c.y);
        x = sx = c.x;
        y = sy = c.y;
        break;
      case 'L':
        add(c.x, c.y);
        x = c.x;
        y = c.y;
        break;
      case 'C':
        add(c.x, c.y);
        for (const t of cubicExtrema(x, c.x1, c.x2, c.x)) add(cubicAt(x, c.x1, c.x2, c.x, t), y);
        for (const t of cubicExtrema(y, c.y1, c.y2, c.y)) add(x, cubicAt(y, c.y1, c.y2, c.y, t));
        x = c.x;
        y = c.y;
        break;
      case 'Z':
        x = sx;
        y = sy;
        break;
    }
  }
  // Die Extrema oben nutzen jeweils nur eine Koordinate; add() mit der jeweils
  // anderen (bereits enthaltenen) Startkoordinate verfälscht die Box nicht.
  return b;
}

/** Affine Abbildung x' = a·x + c·y + e, y' = b·x + d·y + f. */
export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export function transformPath(path: Path, m: Matrix): Path {
  const tx = (x: number, y: number) => m.a * x + m.c * y + m.e;
  const ty = (x: number, y: number) => m.b * x + m.d * y + m.f;
  return path.map((c): Cmd => {
    switch (c.t) {
      case 'M':
      case 'L':
        return { t: c.t, x: tx(c.x, c.y), y: ty(c.x, c.y) };
      case 'C':
        return {
          t: 'C',
          x1: tx(c.x1, c.y1),
          y1: ty(c.x1, c.y1),
          x2: tx(c.x2, c.y2),
          y2: ty(c.x2, c.y2),
          x: tx(c.x, c.y),
          y: ty(c.x, c.y),
        };
      case 'Z':
        return c;
    }
  });
}

export function translatePath(path: Path, dx: number, dy: number): Path {
  return transformPath(path, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy });
}

/** Skaliert um den Ursprung und verschiebt anschließend. */
export function scaleTranslate(path: Path, s: number, dx: number, dy: number): Path {
  return transformPath(path, { a: s, b: 0, c: 0, d: s, e: dx, f: dy });
}

export function formatNumber(n: number, decimals = 3): string {
  let s = n.toFixed(decimals);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

/** Serialisiert als SVG-Pfaddaten mit absoluten Befehlen. */
export function toD(path: Path, decimals = 3): string {
  const f = (n: number) => formatNumber(n, decimals);
  const out: string[] = [];
  for (const c of path) {
    switch (c.t) {
      case 'M':
        out.push(`M${f(c.x)} ${f(c.y)}`);
        break;
      case 'L':
        out.push(`L${f(c.x)} ${f(c.y)}`);
        break;
      case 'C':
        out.push(`C${f(c.x1)} ${f(c.y1)} ${f(c.x2)} ${f(c.y2)} ${f(c.x)} ${f(c.y)}`);
        break;
      case 'Z':
        out.push('Z');
        break;
    }
  }
  return out.join('');
}

/**
 * Liest SVG-Pfaddaten (M, L, H, V, C, S, Q, T, Z – absolut und relativ).
 * Elliptische Bögen (A) erzeugt die App nie; sie werden als Fehler gemeldet.
 */
export function parseD(d: string): Path {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const b = new PathBuilder();
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrl: Pt | null = null;
  let lastType = '';
  const num = (): number => {
    const tok = tokens[i++];
    if (tok === undefined || /^[a-zA-Z]$/.test(tok)) throw new Error('Pfaddaten: Zahl erwartet');
    return parseFloat(tok);
  };
  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (/^[a-zA-Z]$/.test(tok)) {
      cmd = tok;
      i++;
    } else if (cmd === 'M') cmd = 'L';
    else if (cmd === 'm') cmd = 'l';
    else if (cmd === '' || cmd === 'Z' || cmd === 'z') throw new Error('Pfaddaten: Befehl erwartet');
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M':
        x = ox + num();
        y = oy + num();
        sx = x;
        sy = y;
        b.moveTo(x, y);
        break;
      case 'L':
        x = ox + num();
        y = oy + num();
        b.cmds.push({ t: 'L', x, y });
        break;
      case 'H':
        x = ox + num();
        b.cmds.push({ t: 'L', x, y });
        break;
      case 'V':
        y = oy + num();
        b.cmds.push({ t: 'L', x, y });
        break;
      case 'C': {
        const x1 = ox + num();
        const y1 = oy + num();
        const x2 = ox + num();
        const y2 = oy + num();
        x = ox + num();
        y = oy + num();
        b.cmds.push({ t: 'C', x1, y1, x2, y2, x, y });
        lastCtrl = { x: x2, y: y2 };
        break;
      }
      case 'S': {
        const x1 = lastType === 'C' && lastCtrl ? 2 * x - lastCtrl.x : x;
        const y1 = lastType === 'C' && lastCtrl ? 2 * y - lastCtrl.y : y;
        const x2 = ox + num();
        const y2 = oy + num();
        x = ox + num();
        y = oy + num();
        b.cmds.push({ t: 'C', x1, y1, x2, y2, x, y });
        lastCtrl = { x: x2, y: y2 };
        break;
      }
      case 'Q':
      case 'T': {
        let qx: number;
        let qy: number;
        if (cmd.toUpperCase() === 'Q') {
          qx = ox + num();
          qy = oy + num();
        } else {
          qx = lastType === 'Q' && lastCtrl ? 2 * x - lastCtrl.x : x;
          qy = lastType === 'Q' && lastCtrl ? 2 * y - lastCtrl.y : y;
        }
        const ex = ox + num();
        const ey = oy + num();
        b.cmds.push({
          t: 'C',
          x1: x + (2 / 3) * (qx - x),
          y1: y + (2 / 3) * (qy - y),
          x2: ex + (2 / 3) * (qx - ex),
          y2: ey + (2 / 3) * (qy - ey),
          x: ex,
          y: ey,
        });
        x = ex;
        y = ey;
        lastCtrl = { x: qx, y: qy };
        break;
      }
      case 'Z':
        b.cmds.push({ t: 'Z' });
        x = sx;
        y = sy;
        break;
      default:
        throw new Error(`Pfaddaten: Befehl „${cmd}“ wird nicht unterstützt`);
    }
    const up = cmd.toUpperCase();
    lastType = up === 'S' ? 'C' : up === 'T' ? 'Q' : up;
  }
  return b.cmds;
}

/** Zerlegt einen Pfad in seine Teilpfade (jeweils mit M beginnend). */
export function subpaths(path: Path): Path[] {
  const out: Path[] = [];
  let cur: Path | null = null;
  for (const c of path) {
    if (c.t === 'M') {
      cur = [c];
      out.push(cur);
    } else if (cur) {
      cur.push(c);
    }
  }
  return out.filter((s) => s.length > 1);
}

export function isClosed(sub: Path): boolean {
  return sub.length > 0 && sub[sub.length - 1]!.t === 'Z';
}

/** Wandelt einen Teilpfad in einen Polygonzug um (Abweichung höchstens ~tol mm). */
export function flatten(sub: Path, tol = 0.02): Pt[] {
  const pts: Pt[] = [];
  let x = 0;
  let y = 0;
  for (const c of sub) {
    switch (c.t) {
      case 'M':
      case 'L':
        pts.push({ x: c.x, y: c.y });
        x = c.x;
        y = c.y;
        break;
      case 'C': {
        const ddx = Math.max(Math.abs(x - 2 * c.x1 + c.x2), Math.abs(c.x1 - 2 * c.x2 + c.x));
        const ddy = Math.max(Math.abs(y - 2 * c.y1 + c.y2), Math.abs(c.y1 - 2 * c.y2 + c.y));
        const n = Math.max(1, Math.min(200, Math.ceil(Math.sqrt((3 * Math.hypot(ddx, ddy)) / (4 * tol)))));
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          pts.push({ x: cubicAt(x, c.x1, c.x2, c.x, t), y: cubicAt(y, c.y1, c.y2, c.y, t) });
        }
        x = c.x;
        y = c.y;
        break;
      }
      case 'Z':
        break;
    }
  }
  if (isClosed(sub) && pts.length > 1) {
    const a = pts[0]!;
    const z = pts[pts.length - 1]!;
    if (Math.abs(a.x - z.x) < 1e-9 && Math.abs(a.y - z.y) < 1e-9) pts.pop();
  }
  return pts;
}

/** Vorzeichenbehaftete Fläche (in SVG-Koordinaten: positiv = im Uhrzeigersinn). */
export function polygonArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Umlaufzahl des Polygons um den Punkt (0 = außerhalb). */
export function windingNumber(pt: Pt, poly: Pt[]): number {
  let wn = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const cross = (b.x - a.x) * (pt.y - a.y) - (pt.x - a.x) * (b.y - a.y);
    if (a.y <= pt.y) {
      if (b.y > pt.y && cross > 0) wn++;
    } else if (b.y <= pt.y && cross < 0) wn--;
  }
  return wn;
}

export function pointInPolygon(pt: Pt, poly: Pt[]): boolean {
  return windingNumber(pt, poly) !== 0;
}

export function countNodes(path: Path): number {
  let n = 0;
  for (const c of path) if (c.t !== 'Z') n++;
  return n;
}
