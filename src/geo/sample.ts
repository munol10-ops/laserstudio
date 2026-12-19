import { PathBuilder, flatten, subpaths, type Path, type Pt } from './path';

export interface Sample extends Pt {
  /** Einheitstangente in Laufrichtung. */
  tx: number;
  ty: number;
}

/** Bogenlängen-Parametrisierung eines geschlossenen Polygonzugs. */
export class Sampler {
  readonly pts: Pt[];
  readonly cum: number[] = [0];
  readonly length: number;

  constructor(pts: Pt[]) {
    this.pts = pts;
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      total += Math.hypot(b.x - a.x, b.y - a.y);
      this.cum.push(total);
    }
    this.length = total;
  }

  static fromPath(path: Path, tol = 0.01): Sampler | null {
    const first = subpaths(path)[0];
    if (!first) return null;
    const pts = flatten(first, tol);
    if (pts.length < 3) return null;
    const s = new Sampler(pts);
    return s.length > 1e-6 ? s : null;
  }

  private wrap(s: number): number {
    const m = s % this.length;
    return m < 0 ? m + this.length : m;
  }

  private segmentAt(s: number): number {
    let lo = 0;
    let hi = this.pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid]! <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  at(sRaw: number): Sample {
    const s = this.wrap(sRaw);
    const i = this.segmentAt(s);
    const a = this.pts[i]!;
    const b = this.pts[(i + 1) % this.pts.length]!;
    const len = this.cum[i + 1]! - this.cum[i]! || 1;
    const t = (s - this.cum[i]!) / len;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      tx: (b.x - a.x) / len,
      ty: (b.y - a.y) / len,
    };
  }

  /** Bogenlänge des Punktes auf dem Zug, der p am nächsten liegt. */
  nearest(p: Pt): number {
    let best = Infinity;
    let bestS = 0;
    for (let i = 0; i < this.pts.length; i++) {
      const a = this.pts[i]!;
      const b = this.pts[(i + 1) % this.pts.length]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
      if (d < best - 1e-9) {
        best = d;
        bestS = this.cum[i]! + Math.sqrt(l2) * t;
      }
    }
    return bestS;
  }

  /** Punkte des Zugs von s0 bis s1 (s1 > s0, auch über den Nahtpunkt hinweg). */
  slice(s0: number, s1: number): Pt[] {
    const out: Pt[] = [this.at(s0)];
    const span = s1 - s0;
    const start = this.wrap(s0);
    const n = this.pts.length;
    let i = this.segmentAt(start);
    let travelled = this.cum[i + 1]! - start;
    let guard = 0;
    while (travelled < span - 1e-9 && guard++ < n * 2) {
      i = (i + 1) % n;
      out.push(this.pts[i]!);
      travelled += this.cum[i + 1]! - this.cum[i]!;
    }
    out.push(this.at(s1));
    return out;
  }
}

export function polylinePath(pts: Pt[], closed: boolean): Path {
  const b = new PathBuilder();
  pts.forEach((p, i) => (i === 0 ? b.moveTo(p.x, p.y) : b.lineTo(p.x, p.y)));
  if (closed) b.close();
  return b.build();
}

/** Glatte geschlossene Kurve durch die Punkte (Catmull-Rom als kubische Béziers). */
export function smoothClosed(pts: Pt[]): Path {
  const n = pts.length;
  const b = new PathBuilder();
  if (n < 3) return b.build();
  b.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;
    b.cubicTo(
      p1.x + (p2.x - p0.x) / 6,
      p1.y + (p2.y - p0.y) / 6,
      p2.x - (p3.x - p1.x) / 6,
      p2.y - (p3.y - p1.y) / 6,
      p2.x,
      p2.y,
    );
  }
  return b.close().build();
}
