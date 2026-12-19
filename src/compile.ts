import {
  bbox,
  emptyBBox,
  flatten,
  isClosed,
  isEmptyBBox,
  pointInPolygon,
  scaleTranslate,
  subpaths,
  transformPath,
  unionBBox,
  type BBox,
  type Path,
  type Pt,
} from './geo/path';
import { circle } from './geo/shapes';
import { figurePath } from './art/figures';
import type { Design, Motif, Op, PartParams, TextBlock } from './model/types';
import { DEFAULT_SERIES } from './model/types';
import { fitArea, getTemplate, holeGeometry, type FitArea, type HoleGeom, type TemplateDef } from './templates';
import { buildFrame, frameDepth } from './templates/frames';
import { DEFAULT_FONT_ID, type FontLookup } from './text/fonts';
import { layoutUnitCached, weldedPath, type UnitLayout } from './text/layout';

export interface CompiledText {
  id: string;
  op: Op;
  /**
   * Konturen in Teilkoordinaten (mm, Ursprung = linke obere Ecke des Teils).
   * Bei Schnitt- und Ritztext mit „Vereinigen“ bereits ohne Überlappungen.
   */
  path: Path;
  /**
   * Konturen für den Export. Gravierter Text wird hier immer vereinigt, damit
   * die Fläche unabhängig von der Füllregel des Importprogramms gleich bleibt.
   */
  exportPath(): Path;
  /** Auswahlrahmen (Satzspiegel bzw. Konturen, je nachdem was größer ist). */
  box: BBox;
  /** Gerader Text: Mitte des Satzspiegels. Bogentext: Mittelpunkt des Kreises. */
  center: { x: number; y: number };
  /** Tatsächlich verwendete Versalhöhe in mm. */
  size: number;
  /** Radius der Grundlinie in mm (nur Bogentext). */
  radius: number | null;
  missing: string[];
  /** Die gewählte Schrift ist nicht geladen; es wurde eine Ersatzschrift benutzt. */
  fontMissing: boolean;
  /** Bereich, in den der Block eingepasst wurde (Vorlage oder eigenes Textfeld). */
  area: FitArea;
}

export interface CompiledMotif {
  id: string;
  op: Op;
  /** Konturen in Teilkoordinaten, ohne Überlappungen. */
  path: Path;
  box: BBox;
  center: { x: number; y: number };
  size: number;
}

export interface Compiled {
  def: TemplateDef;
  part: PartParams;
  size: { w: number; h: number };
  outline: Path;
  holes: Path[];
  frame: { op: Op; path: Path }[];
  texts: CompiledText[];
  motifs: CompiledMotif[];
  fit: FitArea;
  /** Ausdehnung der gesamten Geometrie in Teilkoordinaten. */
  bbox: BBox;
  /** Hinweise auf Konflikte in der Geometrie (Loch außerhalb, Rahmen kreuzt Loch). */
  notes: string[];
}

export const MIN_TEXT_SIZE = 1;
export const MAX_TEXT_SIZE = 150;

/** Größte Versalhöhe, bei der der (zentrierte) Block in den Textbereich passt. */
export function fitSize(unit: UnitLayout, fit: FitArea): number {
  if (!unit.ink) return 5;
  const hw = Math.max(Math.abs(unit.ink.minX), Math.abs(unit.ink.maxX), 1e-6);
  const hh = Math.max(Math.abs(unit.ink.minY), Math.abs(unit.ink.maxY), 1e-6);
  const k = fit.kind === 'rect' ? Math.min(fit.rx / hw, fit.ry / hh) : 1 / Math.hypot(hw / fit.rx, hh / fit.ry);
  return Math.max(MIN_TEXT_SIZE, Math.min(MAX_TEXT_SIZE, k * 0.94));
}

/** Größter Winkel, den automatisch eingepasster Bogentext überspannt (150°). */
const ARC_MAX_SPAN = (150 * Math.PI) / 180;

/**
 * Größe und Grundlinienradius für Bogentext. Der automatische Radius legt die
 * äußerste Zeile so, dass sie den Textbereich der Vorlage gerade ausnutzt:
 * oben ragen die Buchstaben nach außen, unten nur die Unterlängen.
 */
function arcMetrics(block: TextBlock, straight: UnitLayout, fit: FitArea): { size: number; radius: number } {
  const fitR = Math.min(fit.rx, fit.ry);
  const reach = block.curve === 'top' ? 1.05 : 0.35;
  const auto = !(block.curveRadius > 0);
  const radiusFor = (size: number) => (auto ? Math.max(size, fitR - reach * size) : block.curveRadius);
  let size = block.autoFit ? Math.max(MIN_TEXT_SIZE, 0.22 * fitR) : block.size;
  if (block.autoFit) {
    const w = Math.max(straight.box.w, 1e-6);
    size = Math.min(size, (ARC_MAX_SPAN * radiusFor(size)) / w);
    size = Math.max(MIN_TEXT_SIZE, Math.min(MAX_TEXT_SIZE, size));
  }
  return { size, radius: radiusFor(size) };
}

export const MIN_MOTIF_SIZE = 2;
export const MAX_MOTIF_SIZE = 300;

function compileMotif(m: Motif, size: { w: number; h: number }): CompiledMotif | null {
  const u = figurePath(m.figure);
  if (!u) return null;
  const s = Math.max(MIN_MOTIF_SIZE, Math.min(MAX_MOTIF_SIZE, m.size));
  const center = { x: size.w / 2 + m.x, y: size.h / 2 + m.y };
  const a = (m.rotation * Math.PI) / 180;
  const c = Math.cos(a) * s;
  const sn = Math.sin(a) * s;
  const path = transformPath(u.path, { a: c, b: sn, c: -sn, d: c, e: center.x, f: center.y });
  return { id: m.id, op: m.op, path, box: bbox(path), center, size: s };
}

function compileText(block: TextBlock, partFit: FitArea, fonts: FontLookup): CompiledText {
  const wanted = fonts(block.fontId);
  const lf = wanted ?? fonts(DEFAULT_FONT_ID);
  // Eigenes Textfeld: gleiche Mitte wie der Textbereich der Vorlage, aber feste Größe.
  const fit: FitArea =
    block.box && block.curve === 'none'
      ? { kind: 'rect', cx: partFit.cx, cy: partFit.cy, rx: Math.max(0.5, block.box.w / 2), ry: Math.max(0.5, block.box.h / 2) }
      : partFit;
  const area: FitArea = { ...fit, cx: fit.cx + block.x, cy: fit.cy + block.y };
  const center = { x: fit.cx + block.x, y: fit.cy + block.y };
  if (!lf) {
    return {
      id: block.id,
      op: block.op,
      path: [],
      exportPath: () => [],
      box: { minX: center.x - 2, minY: center.y - 2, maxX: center.x + 2, maxY: center.y + 2 },
      center,
      size: block.size,
      radius: null,
      missing: [],
      fontMissing: true,
      area,
    };
  }
  const base = { tracking: block.tracking, lineHeight: block.lineHeight, align: block.align };
  const straight = layoutUnitCached(lf, block.text, base);
  let unit = straight;
  let size: number;
  let radius: number | null = null;
  if (block.curve === 'none') {
    size = block.autoFit ? fitSize(unit, fit) : block.size;
  } else {
    const m = arcMetrics(block, straight, fit);
    size = m.size;
    radius = m.radius;
    unit = layoutUnitCached(lf, block.text, { ...base, curve: block.curve, radius: radius / size });
  }

  const place = (p: Path) => scaleTranslate(p, size, center.x, center.y);
  const weldNow = block.op !== 'engrave' && block.weld;
  const path = place(weldNow ? weldedPath(unit) : unit.path);
  let exported: Path | null = block.op === 'engrave' ? null : path;
  const exportPath = () => (exported ??= place(weldedPath(unit)));

  const inkBox = (ink: BBox): BBox => ({
    minX: center.x + ink.minX * size,
    maxX: center.x + ink.maxX * size,
    minY: center.y + ink.minY * size,
    maxY: center.y + ink.maxY * size,
  });
  let box: BBox;
  if (unit.curved) {
    box = unit.ink ? inkBox(unit.ink) : { minX: center.x - 2, minY: center.y - 2, maxX: center.x + 2, maxY: center.y + 2 };
  } else {
    box = {
      minX: center.x - Math.max(1, (unit.box.w * size) / 2),
      maxX: center.x + Math.max(1, (unit.box.w * size) / 2),
      minY: center.y - (unit.box.h * size) / 2,
      maxY: center.y + (unit.box.h * size) / 2,
    };
    if (unit.ink) box = unionBBox(box, inkBox(unit.ink));
  }
  return { id: block.id, op: block.op, path, exportPath, box, center, size, radius, missing: unit.missing, fontMissing: !wanted, area };
}

function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

/** Kommt eine Rahmenlinie oder -fläche einem Loch näher als 0,3 mm? */
function frameHitsHole(frame: { path: Path }[], holes: HoleGeom[]): boolean {
  if (holes.length === 0) return false;
  for (const f of frame) {
    for (const sub of subpaths(f.path)) {
      const pts = flatten(sub, 0.05);
      const n = isClosed(sub) ? pts.length : pts.length - 1;
      for (let i = 0; i < n; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        for (const h of holes) {
          if (segmentDistance({ x: h.cx, y: h.cy }, a, b) < h.r + 0.3) return true;
        }
      }
    }
  }
  return false;
}

interface PartGeometry {
  def: TemplateDef;
  part: PartParams;
  size: { w: number; h: number };
  outline: Path;
  holes: Path[];
  frame: { op: Op; path: Path }[];
  fit: FitArea;
  notes: string[];
}

function buildPart(design: Design): PartGeometry {
  const def = getTemplate(design.templateId);
  const part = def.normalize(design.part);
  const size = def.size(part);
  const outline = def.outline(part);
  const holeMode = def.holeModes.includes(part.hole.mode) ? part.hole.mode : 'none';
  const holePart = { ...part, hole: { ...part.hole, mode: holeMode } };
  const holeGeom = def.holes ? def.holes(holePart) : holeGeometry(holePart, size);
  const holes = holeGeom.map((h) => circle(h.cx, h.cy, h.r));
  const frame = buildFrame(part.frame.style, part.frame.inset, {
    size,
    guide: (inset) => def.guide(part, inset),
    anchors: def.anchors(part),
  }).items;
  const fit = fitArea(def, part, frameDepth(part.frame.style, part.frame.inset, size));

  const notes: string[] = [];
  const poly = flatten(subpaths(outline)[0] ?? [], 0.05);
  const holeOutside = holes.some((h) => flatten(h, 0.05).some((p) => !pointInPolygon(p, poly)));
  if (holeOutside) notes.push('Das Aufhängeloch liegt nicht vollständig im Teil. Durchmesser oder Steg verkleinern.');
  else if (frameHitsHole(frame, holeGeom)) {
    notes.push('Der Rahmen kreuzt das Aufhängeloch. Abstand zum Rand ändern, anderen Rahmen wählen oder das Loch versetzen.');
  }
  return { def, part, size, outline, holes, frame, fit, notes };
}

// Form, Löcher und Rahmen hängen nur von Vorlage und Maßen ab. Solange sich
// daran nichts ändert (Text tippen, Text ziehen), wird das Ergebnis wiederverwendet.
let lastPart: { key: string; value: PartGeometry } | null = null;

function partGeometry(design: Design): PartGeometry {
  const key = `${design.templateId}|${JSON.stringify(design.part)}`;
  if (lastPart?.key !== key) lastPart = { key, value: buildPart(design) };
  return lastPart.value;
}

/** Erzeugt aus dem Entwurf die komplette Geometrie in Millimetern. */
export function compileDesign(design: Design, fonts: FontLookup): Compiled {
  const { def, part, size, outline, holes, frame, fit, notes } = partGeometry(design);
  const texts = design.texts.map((t) => compileText(t, fit, fonts));
  const motifs = design.motifs.map((m) => compileMotif(m, size)).filter((m): m is CompiledMotif => m !== null);

  let box = bbox(outline);
  for (const t of texts) {
    if (t.path.length === 0) continue;
    const b = bbox(t.path);
    if (!isEmptyBBox(b)) box = unionBBox(box, b);
  }
  for (const m of motifs) if (!isEmptyBBox(m.box)) box = unionBBox(box, m.box);
  if (isEmptyBBox(box)) box = { ...emptyBBox(), minX: 0, minY: 0, maxX: size.w, maxY: size.h };
  return { def, part, size, outline, holes, frame, texts, motifs, fit, bbox: box, notes };
}

export interface WorkspaceCheck {
  /** Das Design ist größer als die Arbeitsfläche – verschieben hilft nicht. */
  tooLarge: boolean;
  /** Das Design ragt an der aktuellen Position über den Rand. */
  outside: boolean;
  message: string | null;
}

export function checkWorkspace(
  compiled: Compiled,
  pos: { x: number; y: number },
  ws: { width: number; height: number; label: string },
): WorkspaceCheck {
  const w = compiled.bbox.maxX - compiled.bbox.minX;
  const h = compiled.bbox.maxY - compiled.bbox.minY;
  const e = 1e-6;
  const tooLarge = w > ws.width + e || h > ws.height + e;
  const outside =
    pos.x + compiled.bbox.minX < -e ||
    pos.y + compiled.bbox.minY < -e ||
    pos.x + compiled.bbox.maxX > ws.width + e ||
    pos.y + compiled.bbox.maxY > ws.height + e;
  const dims = `${w.toFixed(1).replace('.', ',')} × ${h.toFixed(1).replace('.', ',')} mm`;
  let message: string | null = null;
  if (tooLarge) message = `Das Design (${dims}) ist größer als die Arbeitsfläche (${ws.label}).`;
  else if (outside) message = `Das Design ragt über den Rand der Arbeitsfläche (${ws.label}). Verschiebe es nach innen.`;
  return { tooLarge, outside, message };
}

// ---------------------------------------------------------------------------
// Serie: ein Teil je Name, im Raster auf der Arbeitsfläche
// ---------------------------------------------------------------------------

export const MAX_SERIES_NAMES = 500;

export interface SeriesItem {
  name: string;
  /** Lage des Teil-Ursprungs auf der Arbeitsfläche in mm. */
  x: number;
  y: number;
  compiled: Compiled;
}

export interface SeriesSheet {
  items: SeriesItem[];
}

export interface SeriesLayout {
  names: string[];
  cols: number;
  rows: number;
  perSheet: number;
  /** Rastermaß eines Teils (ohne Abstand). */
  cell: { w: number; h: number };
  sheets: SeriesSheet[];
  /** Grund, warum keine Serie entsteht – sonst null. */
  message: string | null;
  /** Namen über der Obergrenze wurden weggelassen. */
  truncated: boolean;
}

/** Entfernt Gleitkomma-Rauschen (Größenordnung 1e-15) aus Rastermaßen. */
const snap6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** Ein Name je Zeile; Leerzeilen und Leerraum am Rand werden ignoriert. */
export function parseNames(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((n) => n.trim())
    .filter((n) => n.length > 0);
}

/**
 * Baut je Name ein Teil (Text des gewählten Blocks ersetzt, alles andere wie im
 * Entwurf) und ordnet die Teile zeilenweise im Raster an. Passt nicht alles auf
 * eine Arbeitsfläche, entstehen weitere Bögen.
 */
export function compileSeries(
  design: Design,
  fonts: FontLookup,
  ws: { width: number; height: number; label: string },
): SeriesLayout {
  const all = parseNames(design.series?.names ?? '');
  const names = all.slice(0, MAX_SERIES_NAMES);
  const series = design.series ?? DEFAULT_SERIES;
  const empty: SeriesLayout = {
    names,
    cols: 0,
    rows: 0,
    perSheet: 0,
    cell: { w: 0, h: 0 },
    sheets: [],
    message: null,
    truncated: all.length > names.length,
  };
  const target = design.texts.find((t) => t.id === series.blockId) ?? design.texts[0];
  if (!target) return { ...empty, message: 'Der Entwurf hat keinen Textblock, in den die Namen eingesetzt werden könnten.' };
  if (names.length === 0) return { ...empty, message: 'Noch keine Namen eingetragen.' };

  const compiled = names.map((name) =>
    compileDesign({ ...design, texts: design.texts.map((t) => (t.id === target.id ? { ...t, text: name } : t)) }, fonts),
  );
  // Rastermaß: größte Ausdehnung über alle Teile (Text kann über das Teil hinausragen).
  let box = emptyBBox();
  for (const c of compiled) box = unionBBox(box, c.bbox);
  const cell = { w: snap6(box.maxX - box.minX), h: snap6(box.maxY - box.minY) };
  const gap = Math.max(0, series.gap);
  const margin = Math.max(0, series.margin);
  const e = 1e-6;
  const cols = Math.floor((ws.width - 2 * margin + gap + e) / (cell.w + gap));
  const rows = Math.floor((ws.height - 2 * margin + gap + e) / (cell.h + gap));
  if (cols < 1 || rows < 1) {
    return {
      ...empty,
      cell,
      message: `Ein Teil (${cell.w.toFixed(1).replace('.', ',')} × ${cell.h.toFixed(1).replace('.', ',')} mm) passt mit ${String(margin).replace('.', ',')} mm Rand nicht auf die Arbeitsfläche (${ws.label}).`,
    };
  }
  const perSheet = cols * rows;
  const sheets: SeriesSheet[] = [];
  compiled.forEach((c, i) => {
    const k = i % perSheet;
    if (k === 0) sheets.push({ items: [] });
    const col = k % cols;
    const row = Math.floor(k / cols);
    sheets[sheets.length - 1]!.items.push({
      name: names[i]!,
      x: snap6(margin + col * (cell.w + gap) - box.minX),
      y: snap6(margin + row * (cell.h + gap) - box.minY),
      compiled: c,
    });
  });
  return { ...empty, cols, rows, perSheet, cell, sheets };
}
