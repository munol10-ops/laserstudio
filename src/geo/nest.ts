import { bbox, flatten, pointInPolygon, type BBox, type Path } from './path';

function contains(outer: BBox, inner: BBox): boolean {
  const e = 1e-6;
  return (
    inner.minX >= outer.minX - e && inner.maxX <= outer.maxX + e && inner.minY >= outer.minY - e && inner.maxY <= outer.maxY + e
  );
}

/**
 * Sortiert geschlossene Konturen so, dass innen liegende vor den sie
 * umschließenden stehen (tiefste Verschachtelung zuerst). Innenteile werden
 * dadurch geschnitten, solange das Werkstück noch fest im Material sitzt.
 */
export function orderInnerFirst(contours: Path[]): Path[] {
  const info = contours.map((path, index) => ({ path, index, box: bbox(path), poly: flatten(path, 0.05), depth: 0 }));
  for (const a of info) {
    if (a.poly.length === 0) continue;
    const probes = [a.poly[0]!, a.poly[Math.floor(a.poly.length / 3)]!, a.poly[Math.floor((2 * a.poly.length) / 3)]!];
    for (const b of info) {
      if (a === b || b.poly.length < 3 || !contains(b.box, a.box)) continue;
      const hits = probes.filter((p) => pointInPolygon(p, b.poly)).length;
      if (hits >= 2) a.depth++;
    }
  }
  return info.sort((a, b) => b.depth - a.depth || a.index - b.index).map((i) => i.path);
}
