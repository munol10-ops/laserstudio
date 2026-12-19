import { PathBuilder, type Path, type Pt } from './path';

export interface Corner extends Pt {
  /** Eckenradius in mm (0 = scharfe Ecke). */
  r?: number;
}

/**
 * Geschlossenes Polygon mit abgerundeten Ecken. Die Punkte müssen in
 * SVG-Koordinaten im Uhrzeigersinn angegeben sein.
 */
export function roundedPolygon(corners: Corner[]): Path {
  const n = corners.length;
  const b = new PathBuilder();
  for (let i = 0; i < n; i++) {
    const v = corners[i]!;
    const p = corners[(i + n - 1) % n]!;
    const q = corners[(i + 1) % n]!;
    const inLen = Math.hypot(v.x - p.x, v.y - p.y);
    const outLen = Math.hypot(q.x - v.x, q.y - v.y);
    const d1 = { x: (v.x - p.x) / inLen, y: (v.y - p.y) / inLen };
    const d2 = { x: (q.x - v.x) / outLen, y: (q.y - v.y) / outLen };
    const cross = d1.x * d2.y - d1.y * d2.x;
    const dot = d1.x * d2.x + d1.y * d2.y;
    const turn = Math.atan2(cross, dot); // Richtungsänderung an der Ecke
    let r = v.r ?? 0;
    if (r > 1e-6 && Math.abs(turn) > 1e-6) {
      // Abstand Ecke -> Tangentenpunkt; höchstens die halbe angrenzende Kante.
      let t = r * Math.tan(Math.abs(turn) / 2);
      const tMax = Math.min(inLen, outLen) / 2;
      if (t > tMax) {
        t = tMax;
        r = t / Math.tan(Math.abs(turn) / 2);
      }
      const t1 = { x: v.x - d1.x * t, y: v.y - d1.y * t };
      const sign = turn > 0 ? 1 : -1;
      // Mittelpunkt: vom ersten Tangentenpunkt senkrecht zur Einlaufrichtung nach innen.
      const c = { x: t1.x - sign * d1.y * r, y: t1.y + sign * d1.x * r };
      const a0 = Math.atan2(t1.y - c.y, t1.x - c.x);
      if (i === 0) b.moveTo(t1.x, t1.y);
      b.arc(c.x, c.y, r, r, a0, a0 + turn);
    } else if (i === 0) {
      b.moveTo(v.x, v.y);
    } else {
      b.lineTo(v.x, v.y);
    }
  }
  return b.close().build();
}

export function roundedRect(x: number, y: number, w: number, h: number, r: number): Path {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  return roundedPolygon([
    { x, y, r: rr },
    { x: x + w, y, r: rr },
    { x: x + w, y: y + h, r: rr },
    { x, y: y + h, r: rr },
  ]);
}

export function ellipse(cx: number, cy: number, rx: number, ry: number): Path {
  // Start oben, im Uhrzeigersinn.
  return new PathBuilder()
    .moveTo(cx, cy - ry)
    .arc(cx, cy, rx, ry, -Math.PI / 2, (3 * Math.PI) / 2)
    .close()
    .build();
}

export function circle(cx: number, cy: number, r: number): Path {
  return ellipse(cx, cy, r, r);
}

/**
 * Rechteck mit nach innen gewölbten (eingezogenen) Viertelkreis-Ecken.
 * inset verschiebt die Kontur parallel nach innen.
 */
export function notchedRect(w: number, h: number, r: number, inset = 0): Path {
  const R = r + inset; // Radius der Einbuchtung um die jeweilige Außenecke
  const k = Math.sqrt(Math.max(0, R * R - inset * inset)); // Schnitt Bogen/Kante
  const aIn = Math.atan2(inset, k); // Winkel des Schnittpunkts gegenüber der Kante
  const b = new PathBuilder();
  const H = Math.PI / 2;
  b.moveTo(k, inset);
  b.lineTo(w - k, inset);
  b.arc(w, 0, R, R, Math.PI - aIn, H + aIn); // oben rechts (gegen den Uhrzeigersinn)
  b.lineTo(w - inset, h - k);
  b.arc(w, h, R, R, -H - aIn, -Math.PI + aIn); // unten rechts
  b.lineTo(k, h - inset);
  b.arc(0, h, R, R, -aIn, -H + aIn); // unten links
  b.lineTo(inset, k);
  b.arc(0, 0, R, R, H - aIn, aIn); // oben links
  return b.close().build();
}

/** Parallelversatz eines konvexen, im Uhrzeigersinn orientierten Polygons nach innen. */
export function insetPolygon(pts: Pt[], d: number): Pt[] {
  const n = pts.length;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n]!;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const dx = (q.x - p.x) / len;
    const dy = (q.y - p.y) / len;
    // Innennormale für Uhrzeigersinn bei y nach unten: (-dy, dx)
    return { px: p.x - dy * d, py: p.y + dx * d, dx, dy };
  });
  return pts.map((_, i) => {
    const a = lines[(i + n - 1) % n]!;
    const b = lines[i]!;
    const det = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(det) < 1e-12) return { x: b.px, y: b.py };
    const t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / det;
    return { x: a.px + a.dx * t, y: a.py + a.dy * t };
  });
}
