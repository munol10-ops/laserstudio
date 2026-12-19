import paper from 'paper/dist/paper-core';
import { toD, type Path } from './path';

// paper.js wird nur als Geometriekern für Boolesche Operationen benutzt. Der
// Scope bekommt eine 1×1-Zeichenfläche, auf die nie gezeichnet wird; alle
// Objekte entstehen mit insert:false und landen nicht im Projekt.
let scope: paper.PaperScope | null = null;

function getScope(): paper.PaperScope {
  if (!scope) {
    scope = new paper.PaperScope();
    scope.setup(new paper.Size(1, 1));
  }
  scope.activate();
  return scope;
}

function toPaper(path: Path, fillRule: 'nonzero' | 'evenodd' = 'nonzero'): paper.CompoundPath {
  const s = getScope();
  return new s.CompoundPath({ pathData: toD(path, 6), fillRule, insert: false });
}

function fromPaper(item: paper.PathItem): Path {
  const out: Path = [];
  const paths: paper.Path[] =
    item instanceof paper.CompoundPath ? (item.children as paper.Path[]) : [item as paper.Path];
  for (const p of paths) {
    const segs = p.segments;
    if (!segs || segs.length < 2) continue;
    const first = segs[0]!;
    out.push({ t: 'M', x: first.point.x, y: first.point.y });
    const count = p.closed ? segs.length : segs.length - 1;
    for (let i = 0; i < count; i++) {
      const a = segs[i]!;
      const b = segs[(i + 1) % segs.length]!;
      const straight = a.handleOut.isZero() && b.handleIn.isZero();
      const closing = p.closed && i === count - 1;
      if (straight) {
        if (!closing) out.push({ t: 'L', x: b.point.x, y: b.point.y });
      } else {
        out.push({
          t: 'C',
          x1: a.point.x + a.handleOut.x,
          y1: a.point.y + a.handleOut.y,
          x2: b.point.x + b.handleIn.x,
          y2: b.point.y + b.handleIn.y,
          x: b.point.x,
          y: b.point.y,
        });
      }
    }
    if (p.closed) out.push({ t: 'Z' });
  }
  return out;
}

/** Vereinigung zweier geschlossener Flächen. */
export function unite(a: Path, b: Path): Path {
  const pa = toPaper(a);
  const pb = toPaper(b);
  const res = pa.unite(pb, { insert: false });
  return fromPaper(res);
}

/**
 * Löst Überlappungen innerhalb eines Pfades auf (Vereinigung nach der
 * Nonzero-Regel). Das Ergebnis füllt sich unter Nonzero und Even-Odd gleich.
 */
export function uniteSelf(a: Path): Path {
  if (a.length === 0) return a;
  const pa = toPaper(a, 'nonzero');
  // Ohne zweiten Operanden löst paper.js nur die Selbstüberschneidungen auf.
  const res = (pa as unknown as { unite(p?: paper.PathItem, o?: object): paper.PathItem }).unite(undefined, {
    insert: false,
  });
  return fromPaper(res);
}

/** Fläche a ohne die Fläche b. */
export function subtract(a: Path, b: Path): Path {
  return fromPaper(toPaper(a).subtract(toPaper(b), { insert: false }));
}

/** Gemeinsame Fläche von a und b. */
export function intersect(a: Path, b: Path): Path {
  return fromPaper(toPaper(a).intersect(toPaper(b), { insert: false }));
}
