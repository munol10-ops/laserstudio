import type { Compiled } from '../compile';
import { orderInnerFirst } from '../geo/nest';
import {
  bbox,
  countNodes,
  emptyBBox,
  formatNumber,
  isClosed,
  isEmptyBBox,
  subpaths,
  toD,
  translatePath,
  unionBBox,
  type BBox,
  type Path,
} from '../geo/path';
import { OP_COLOR } from '../model/types';

export interface ExportShapes {
  /** Gefüllte Flächen (Gravur), je Eintrag ein <path>. */
  engrave: Path[];
  /** Ritzlinien, je Eintrag ein <path>. */
  score: Path[];
  /** Geschlossene Schnittkonturen, innen liegende zuerst; je Kontur ein <path>. */
  cut: Path[];
  bbox: BBox;
}

export interface SvgExport {
  svg: string;
  /** Dokumentgröße in mm. */
  width: number;
  height: number;
  pathCount: number;
  nodeCount: number;
}

/** Ein Teil mit seiner Lage im Dokument (für Serienbögen). */
export interface Placed {
  compiled: Compiled;
  dx: number;
  dy: number;
}

/**
 * Ordnet die Geometrie nach Bearbeitungsart und rückt sie an den Ursprung:
 * Die linke obere Ecke der Gesamtausdehnung liegt bei (0, 0).
 */
export function collectShapes(input: Compiled | Placed[]): ExportShapes {
  const items: Placed[] = Array.isArray(input) ? input : [{ compiled: input, dx: 0, dy: 0 }];
  const engrave: Path[] = [];
  const score: Path[] = [];
  const cutRaw: Path[] = [];

  for (const { compiled, dx, dy } of items) {
    const put = (p: Path) => (dx === 0 && dy === 0 ? p : translatePath(p, dx, dy));
    for (const f of compiled.frame) {
      if (f.path.length === 0) continue;
      if (f.op === 'engrave') engrave.push(put(f.path));
      else if (f.op === 'score') score.push(put(f.path));
      else cutRaw.push(put(f.path));
    }
    for (const m of compiled.motifs) {
      if (m.path.length === 0) continue;
      if (m.op === 'engrave') engrave.push(put(m.path));
      else if (m.op === 'score') score.push(put(m.path));
      else cutRaw.push(put(m.path));
    }
    for (const t of compiled.texts) {
      const p = t.exportPath();
      if (p.length === 0) continue;
      if (t.op === 'engrave') engrave.push(put(p));
      else if (t.op === 'score') score.push(put(p));
      else cutRaw.push(put(p));
    }
    for (const h of compiled.holes) cutRaw.push(put(h));
    cutRaw.push(put(compiled.outline));
  }

  // Jede Schnittkontur wird ein eigener, ausdrücklich geschlossener Pfad.
  const contours: Path[] = [];
  for (const p of cutRaw) {
    for (const sub of subpaths(p)) contours.push(isClosed(sub) ? sub : [...sub, { t: 'Z' }]);
  }
  const cut = orderInnerFirst(contours);

  let box = emptyBBox();
  for (const p of [...engrave, ...score, ...cut]) {
    const b = bbox(p);
    if (!isEmptyBBox(b)) box = unionBBox(box, b);
  }
  if (isEmptyBBox(box)) box = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const shift = (p: Path) => translatePath(p, -box.minX, -box.minY);
  return {
    engrave: engrave.map(shift),
    score: score.map(shift),
    cut: cut.map(shift),
    bbox: { minX: 0, minY: 0, maxX: box.maxX - box.minX, maxY: box.maxY - box.minY },
  };
}

export interface SvgOptions {
  /** Alles in Schwarz (für den PNG-Fallback). */
  mono?: boolean;
  /** Linienstärke der Konturen in mm. */
  strokeWidth?: number;
  /** Pixelmaße statt mm im Wurzelelement (nur für die PNG-Rasterung). */
  pixelSize?: { width: number; height: number };
}

/**
 * Baut das SVG nach den Importregeln der xTool-Software: Maße in mm,
 * viewBox 1 Einheit = 1 mm, ausschließlich <path>-Elemente mit absoluten,
 * fertig transformierten Koordinaten; kein Text, keine Gruppen, kein CSS.
 * Reihenfolge: Gravur, Ritzen, Schneiden (innen vor außen).
 */
export function buildSvg(input: Compiled | Placed[], opts: SvgOptions = {}): SvgExport {
  const shapes = collectShapes(input);
  const width = shapes.bbox.maxX;
  const height = shapes.bbox.maxY;
  const sw = formatNumber(opts.strokeWidth ?? 0.1, 3);
  const color = (op: 'engrave' | 'score' | 'cut') => (opts.mono ? '#000000' : OP_COLOR[op]);
  const lines: string[] = [];
  let nodeCount = 0;
  const emit = (attrs: string, p: Path) => {
    nodeCount += countNodes(p);
    lines.push(`<path ${attrs} d="${toD(p)}"/>`);
  };
  for (const p of shapes.engrave) emit(`fill="${color('engrave')}" stroke="none"`, p);
  for (const p of shapes.score) emit(`fill="none" stroke="${color('score')}" stroke-width="${sw}"`, p);
  for (const p of shapes.cut) emit(`fill="none" stroke="${color('cut')}" stroke-width="${sw}"`, p);

  const w = formatNumber(width, 3);
  const h = formatNumber(height, 3);
  const dims = opts.pixelSize
    ? `width="${opts.pixelSize.width}" height="${opts.pixelSize.height}"`
    : `width="${w}mm" height="${h}mm"`;
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" ${dims} viewBox="0 0 ${w} ${h}">\n` +
    lines.join('\n') +
    `\n</svg>\n`;
  return { svg, width, height, pathCount: lines.length, nodeCount };
}
