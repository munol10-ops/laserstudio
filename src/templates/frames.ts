import { PathBuilder, bbox, isEmptyBBox, type Path, type Pt } from '../geo/path';
import { Sampler, polylinePath, smoothClosed } from '../geo/sample';
import { circle } from '../geo/shapes';
import type { FrameStyle, Op } from '../model/types';

export interface FrameContext {
  size: { w: number; h: number };
  /** Geschlossene, im Uhrzeigersinn laufende Parallelkontur im Abstand inset. */
  guide(inset: number): Path;
  /** Bezugspunkte für Eckornamente. */
  anchors: Pt[];
}

export interface FrameResult {
  items: { op: Op; path: Path }[];
  /** Wie weit der Rahmen von der Außenkante nach innen reicht (mm). */
  depth: number;
}

/** Maßstab der Ornamente: wächst moderat mit der Teilgröße. */
export function frameUnit(size: { w: number; h: number }): number {
  return Math.max(0.6, Math.min(1.5, Math.min(size.w, size.h) / 40));
}

export function frameDepth(style: FrameStyle, inset: number, size: { w: number; h: number }): number {
  const u = frameUnit(size);
  switch (style) {
    case 'none':
      return 0;
    case 'double':
      return inset + 1.2 * u;
    case 'deco':
      return inset + 1.2 * u;
    case 'wave':
      return inset + 1.4 * u;
    case 'dots':
      return inset + 0.8 * u;
    case 'laurel':
      return inset + 3.8 * u;
    case 'geo':
      return inset + 3 * u;
  }
}

function usable(path: Path): boolean {
  if (path.length === 0) return false;
  const b = bbox(path);
  return !isEmptyBBox(b) && b.maxX - b.minX > 2 && b.maxY - b.minY > 2;
}

function topCenter(s: Sampler, size: { w: number; h: number }): number {
  return s.nearest({ x: size.w / 2, y: -1e4 });
}

function leaf(b: PathBuilder, p: Pt, dx: number, dy: number, len: number, width: number): void {
  const nx = -dy;
  const ny = dx;
  const tip = { x: p.x + dx * len, y: p.y + dy * len };
  const h = width / 2;
  b.moveTo(p.x, p.y);
  b.cubicTo(
    p.x + dx * len * 0.25 + nx * h * 1.1,
    p.y + dy * len * 0.25 + ny * h * 1.1,
    p.x + dx * len * 0.7 + nx * h * 0.9,
    p.y + dy * len * 0.7 + ny * h * 0.9,
    tip.x,
    tip.y,
  );
  b.cubicTo(
    p.x + dx * len * 0.7 - nx * h * 0.9,
    p.y + dy * len * 0.7 - ny * h * 0.9,
    p.x + dx * len * 0.25 - nx * h * 1.1,
    p.y + dy * len * 0.25 - ny * h * 1.1,
    p.x,
    p.y,
  );
  b.close();
}

export function buildFrame(style: FrameStyle, inset: number, ctx: FrameContext): FrameResult {
  const u = frameUnit(ctx.size);
  const depth = frameDepth(style, inset, ctx.size);
  const items: { op: Op; path: Path }[] = [];
  const line = (d: number): boolean => {
    const g = ctx.guide(d);
    if (!usable(g)) return false;
    items.push({ op: 'score', path: g });
    return true;
  };

  switch (style) {
    case 'none':
      break;

    case 'double':
      line(inset);
      line(inset + 1.2 * u);
      break;

    case 'dots': {
      const r = 0.4 * u;
      const g = ctx.guide(inset + r);
      const s = usable(g) ? Sampler.fromPath(g) : null;
      if (!s) break;
      const n = Math.max(6, Math.round(s.length / (2.4 * u)));
      const s0 = topCenter(s, ctx.size);
      const dots: Path = [];
      for (let i = 0; i < n; i++) {
        const p = s.at(s0 + (i * s.length) / n);
        dots.push(...circle(p.x, p.y, r));
      }
      items.push({ op: 'engrave', path: dots });
      break;
    }

    case 'wave': {
      const a = 0.7 * u;
      const g = ctx.guide(inset + a);
      const s = usable(g) ? Sampler.fromPath(g) : null;
      if (!s) break;
      const waves = Math.max(4, Math.round(s.length / (4.5 * u) / 2) * 2);
      const per = 8;
      const s0 = topCenter(s, ctx.size);
      const pts: Pt[] = [];
      for (let i = 0; i < waves * per; i++) {
        const p = s.at(s0 + (i * s.length) / (waves * per));
        const off = a * Math.sin((2 * Math.PI * i) / per);
        pts.push({ x: p.x - p.ty * off, y: p.y + p.tx * off });
      }
      items.push({ op: 'score', path: smoothClosed(pts) });
      break;
    }

    case 'geo': {
      const hz = 1.8 * u;
      line(inset);
      const g = ctx.guide(inset + 0.6 * u + hz / 2);
      const s = usable(g) ? Sampler.fromPath(g) : null;
      if (s) {
        const n = Math.max(8, Math.round(s.length / (1.6 * u) / 2) * 2);
        const s0 = topCenter(s, ctx.size);
        const pts: Pt[] = [];
        for (let i = 0; i < n; i++) {
          const p = s.at(s0 + (i * s.length) / n);
          const off = (i % 2 === 0 ? -1 : 1) * (hz / 2);
          pts.push({ x: p.x - p.ty * off, y: p.y + p.tx * off });
        }
        items.push({ op: 'score', path: polylinePath(pts, true) });
      }
      line(inset + 1.2 * u + hz);
      break;
    }

    case 'deco': {
      line(inset);
      const step = 1.2 * u;
      let base = 0;
      for (let k = 1; k <= 3; k++) {
        const g = ctx.guide(inset + k * step);
        const s = usable(g) ? Sampler.fromPath(g) : null;
        if (!s) break;
        const pos = ctx.anchors.map((a) => s.nearest(a)).sort((x, y) => x - y);
        if (k === 1) {
          let minGap = s.length;
          for (let i = 0; i < pos.length; i++) {
            const next = i + 1 < pos.length ? pos[i + 1]! : pos[0]! + s.length;
            minGap = Math.min(minGap, next - pos[i]!);
          }
          base = 0.34 * minGap;
        }
        const half = base * Math.pow(0.68, k - 1);
        if (half < 0.5) break;
        const brackets: Path = [];
        for (const p of pos) brackets.push(...polylinePath(s.slice(p - half, p + half), false));
        items.push({ op: 'score', path: brackets });
      }
      break;
    }

    case 'laurel': {
      const len = 3 * u;
      const width = 1.15 * u;
      const ang = (32 * Math.PI) / 180;
      const g = ctx.guide(inset + 1.9 * u);
      const s = usable(g) ? Sampler.fromPath(g) : null;
      if (!s) break;
      const sBottom = s.nearest({ x: ctx.size.w / 2, y: 1e4 });
      const sTop = topCenter(s, ctx.size);
      const fwd = (((sTop - sBottom) % s.length) + s.length) % s.length;
      const leaves = new PathBuilder();
      const stems: Path = [];
      for (const dir of [1, -1]) {
        const total = dir === 1 ? fwd : s.length - fwd;
        const from = 0.04 * total;
        const to = 0.93 * total;
        const n = Math.max(2, Math.round((to - from) / (2.3 * u)));
        for (let i = 0; i <= n; i++) {
          const t = from + ((to - from) * i) / n;
          const p = s.at(sBottom + dir * t);
          const tx = p.tx * dir;
          const ty = p.ty * dir;
          if (i === n) {
            leaf(leaves, p, tx, ty, len, width); // Abschlussblatt an der Spitze
            break;
          }
          for (const side of [1, -1]) {
            const c = Math.cos(ang * side);
            const sn = Math.sin(ang * side);
            leaf(leaves, p, tx * c - ty * sn, tx * sn + ty * c, len, width);
          }
        }
        const a = sBottom + dir * from;
        const b = sBottom + dir * to;
        const pts = dir === 1 ? s.slice(a, b) : s.slice(b, a);
        stems.push(...polylinePath(pts, false));
      }
      items.push({ op: 'engrave', path: leaves.build() });
      items.push({ op: 'score', path: stems });
      break;
    }
  }
  return { items, depth };
}
