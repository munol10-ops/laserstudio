import { silhouettePath } from '../art/figures';
import { unite } from '../geo/boolean';
import { bbox, scaleTranslate, translatePath, type Path, type Pt } from '../geo/path';
import { circle, ellipse, insetPolygon, notchedRect, roundedPolygon, roundedRect, type Corner } from '../geo/shapes';
import type { HoleMode, PartParams, TemplateId } from '../model/types';

export type NumKey = 'width' | 'height' | 'radius' | 'extra';

export interface FieldSpec {
  key: NumKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

/** Bereich, in den Text automatisch eingepasst wird (Mitte + Halbachsen). */
export interface FitArea {
  kind: 'rect' | 'ellipse';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface HoleGeom {
  cx: number;
  cy: number;
  r: number;
}

export interface TemplateDef {
  id: TemplateId;
  name: string;
  hint: string;
  defaults: PartParams;
  defaultText: string;
  fields: FieldSpec[];
  variants?: { value: string; label: string }[];
  holeModes: HoleMode[];
  /** Bringt die Parameter in den gültigen Bereich (klemmt Werte, koppelt Maße). */
  normalize(p: PartParams): PartParams;
  /** Außenmaße der Schnittkontur. */
  size(p: PartParams): { w: number; h: number };
  /** Schnittkontur, Bounding-Box = (0, 0, w, h). */
  outline(p: PartParams): Path;
  /** Parallelkontur für Rahmen, im Uhrzeigersinn; leer, wenn kein Platz ist. */
  guide(p: PartParams, inset: number): Path;
  anchors(p: PartParams): Pt[];
  /** Fläche ohne Rahmen und Löcher, in die Text eingepasst wird. */
  body(p: PartParams): { kind: 'rect' | 'ellipse'; x: number; y: number; w: number; h: number };
  /** Eigene Lochlage (z. B. Öse an der Spitze); sonst gilt `holeGeometry`. */
  holes?(p: PartParams): HoleGeom[];
  /** Freie Umrisse haben keine Parallelkontur – Rahmen sind dort abgeschaltet. */
  noFrame?: boolean;
  /** Gruppe in der Formauswahl. */
  group?: 'basis' | 'figur';
  /** Randabstand des Textbereichs als Anteil der kleineren Kante (Vorgabe 0,06). */
  pad?: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));

function clampFields(def: Pick<TemplateDef, 'fields'>, p: PartParams): PartParams {
  const out: PartParams = { ...p, hole: { ...p.hole }, frame: { ...p.frame } };
  for (const f of def.fields) out[f.key] = clamp(out[f.key], f.min, f.max);
  out.hole.diameter = clamp(out.hole.diameter, 1, 20);
  out.hole.margin = clamp(out.hole.margin, 0.5, 50);
  out.frame.inset = clamp(out.frame.inset, 0.5, 30);
  return out;
}

const rectAnchors = (w: number, h: number): Pt[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

const diagAnchors = (cx: number, cy: number, rx: number, ry: number): Pt[] =>
  [-135, -45, 45, 135].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return { x: cx + rx * 2 * Math.cos(a), y: cy + ry * 2 * Math.sin(a) };
  });

function rectGuide(w: number, h: number, r: number, inset: number): Path {
  if (w - 2 * inset < 1 || h - 2 * inset < 1) return [];
  return roundedRect(inset, inset, w - 2 * inset, h - 2 * inset, Math.max(0, r - inset));
}

// ---------------------------------------------------------------------------
// Rechteckige Vorlagen
// ---------------------------------------------------------------------------

function rectTemplate(
  base: Pick<TemplateDef, 'id' | 'name' | 'hint' | 'defaults' | 'defaultText' | 'holeModes'> & {
    limits: { w: [number, number]; h: [number, number] };
  },
): TemplateDef {
  const def: TemplateDef = {
    ...base,
    fields: [
      { key: 'width', label: 'Breite', min: base.limits.w[0], max: base.limits.w[1], step: 1 },
      { key: 'height', label: 'Höhe', min: base.limits.h[0], max: base.limits.h[1], step: 1 },
      { key: 'radius', label: 'Eckenradius', min: 0, max: 100, step: 0.5 },
    ],
    normalize(p) {
      const q = clampFields(def, p);
      q.radius = Math.min(q.radius, q.width / 2, q.height / 2);
      return q;
    },
    size: (p) => ({ w: p.width, h: p.height }),
    outline: (p) => roundedRect(0, 0, p.width, p.height, p.radius),
    guide: (p, inset) => rectGuide(p.width, p.height, p.radius, inset),
    anchors: (p) => rectAnchors(p.width, p.height),
    body: (p) => {
      // Abgerundete Ecken nehmen dem Text etwas Platz; grobe, sichere Näherung.
      const k = p.radius * 0.3;
      return { kind: 'rect', x: k, y: 0, w: p.width - 2 * k, h: p.height };
    },
  };
  return def;
}

const keychain = rectTemplate({
  id: 'keychain',
  name: 'Schlüsselanhänger',
  hint: 'Pillenform mit Loch für den Schlüsselring',
  defaultText: 'Garage',
  holeModes: ['left', 'right', 'top', 'none'],
  limits: { w: [20, 200], h: [10, 100] },
  defaults: {
    width: 60,
    height: 22,
    radius: 11,
    extra: 0,
    variant: '',
    hole: { mode: 'left', diameter: 4, margin: 3 },
    frame: { style: 'none', inset: 2 },
  },
});

const sign = rectTemplate({
  id: 'sign',
  name: 'Namens-/Türschild',
  hint: 'Schild mit optionalen Befestigungslöchern',
  defaultText: 'Familie Müller',
  holeModes: ['none', 'sides', 'corners', 'top'],
  limits: { w: [40, 426], h: [20, 320] },
  defaults: {
    width: 140,
    height: 50,
    radius: 4,
    extra: 0,
    variant: '',
    hole: { mode: 'none', diameter: 4, margin: 4 },
    frame: { style: 'geo', inset: 3 },
  },
});

const bookmark = rectTemplate({
  id: 'bookmark',
  name: 'Lesezeichen',
  hint: 'Schmaler Streifen mit Loch für eine Quaste',
  defaultText: 'Lies\nmich',
  holeModes: ['top', 'none'],
  limits: { w: [15, 100], h: [60, 300] },
  defaults: {
    width: 40,
    height: 150,
    radius: 5,
    extra: 0,
    variant: '',
    hole: { mode: 'top', diameter: 5, margin: 5 },
    frame: { style: 'double', inset: 2 },
  },
});

// ---------------------------------------------------------------------------
// Runder Untersetzer
// ---------------------------------------------------------------------------

const coasterRound: TemplateDef = {
  id: 'coasterRound',
  name: 'Untersetzer rund',
  hint: 'Kreisscheibe',
  defaultText: 'Prost',
  holeModes: ['none', 'top'],
  fields: [{ key: 'width', label: 'Durchmesser', min: 30, max: 320, step: 1 }],
  defaults: {
    width: 90,
    height: 90,
    radius: 0,
    extra: 0,
    variant: '',
    hole: { mode: 'none', diameter: 4, margin: 4 },
    frame: { style: 'laurel', inset: 3 },
  },
  normalize(p) {
    const q = clampFields(coasterRound, p);
    q.height = q.width;
    return q;
  },
  size: (p) => ({ w: p.width, h: p.width }),
  outline: (p) => circle(p.width / 2, p.width / 2, p.width / 2),
  guide: (p, inset) => (p.width / 2 - inset < 1 ? [] : circle(p.width / 2, p.width / 2, p.width / 2 - inset)),
  anchors: (p) => diagAnchors(p.width / 2, p.width / 2, p.width / 2, p.width / 2),
  body: (p) => ({ kind: 'ellipse', x: 0, y: 0, w: p.width, h: p.width }),
};

// ---------------------------------------------------------------------------
// Sechseckiger Untersetzer (flache Seiten oben und unten)
// ---------------------------------------------------------------------------

const COS30 = Math.cos(Math.PI / 6);

function hexGeometry(p: PartParams): { R: number; w: number; h: number; pts: Pt[] } {
  const h = p.height; // Schlüsselweite (flach–flach)
  const R = h / Math.sqrt(3); // Umkreisradius
  // Die Rundung kürzt die Spitzen links/rechts: Abstand Mitte -> Bogenscheitel.
  const reach = R - p.radius * (1 / COS30 - 1);
  const w = 2 * reach;
  const cx = w / 2;
  const cy = h / 2;
  const pts = [180, 240, 300, 0, 60, 120].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) };
  });
  return { R, w, h, pts };
}

const coasterHex: TemplateDef = {
  id: 'coasterHex',
  name: 'Untersetzer sechseckig',
  hint: 'Regelmäßiges Sechseck, Breite ergibt sich aus der Schlüsselweite',
  defaultText: 'Heimat',
  holeModes: ['none', 'top'],
  fields: [
    { key: 'height', label: 'Schlüsselweite (flach–flach)', min: 30, max: 320, step: 1 },
    { key: 'radius', label: 'Eckenradius', min: 0, max: 60, step: 0.5 },
  ],
  defaults: {
    width: 0,
    height: 90,
    radius: 4,
    extra: 0,
    variant: '',
    hole: { mode: 'none', diameter: 4, margin: 4 },
    frame: { style: 'deco', inset: 3 },
  },
  normalize(p) {
    const q = clampFields(coasterHex, p);
    q.radius = Math.min(q.radius, q.height / 4);
    q.width = hexGeometry(q).w;
    return q;
  },
  size: (p) => {
    const g = hexGeometry(p);
    return { w: g.w, h: g.h };
  },
  outline: (p) => roundedPolygon(hexGeometry(p).pts.map((v): Corner => ({ ...v, r: p.radius }))),
  guide: (p, inset) => {
    const g = hexGeometry(p);
    if (g.h / 2 - inset < 1) return [];
    return roundedPolygon(insetPolygon(g.pts, inset).map((v): Corner => ({ ...v, r: Math.max(0, p.radius - inset) })));
  },
  anchors: (p) => hexGeometry(p).pts,
  body: (p) => {
    const g = hexGeometry(p);
    // Inkreis des Sechsecks, leicht in die Breite gestreckt.
    return { kind: 'ellipse', x: g.w / 2 - g.h * 0.54, y: 0, w: g.h * 1.08, h: g.h };
  },
};

// ---------------------------------------------------------------------------
// Geschenkanhänger: Rechteck mit zwei abgeschrägten Ecken am Lochende
// ---------------------------------------------------------------------------

function tagCorners(p: PartParams, inset: number): Corner[] {
  const { width: w, height: h } = p;
  const c = Math.min(p.extra, w / 2 - 1, h / 2);
  const base: Pt[] = [
    { x: c, y: 0 },
    { x: w - c, y: 0 },
    { x: w, y: c },
    { x: w, y: h },
    { x: 0, y: h },
    { x: 0, y: c },
  ];
  const pts = inset > 0 ? insetPolygon(base, inset) : base;
  const rBottom = Math.max(0, p.radius - inset);
  const rTop = Math.max(0, Math.min(p.radius, 1.5) - inset);
  return pts.map((v, i): Corner => ({ ...v, r: i === 3 || i === 4 ? rBottom : rTop }));
}

const giftTag: TemplateDef = {
  id: 'giftTag',
  name: 'Geschenkanhänger',
  hint: 'Klassischer Anhänger mit abgeschrägten Ecken',
  defaultText: 'Für\nOma',
  holeModes: ['top', 'none'],
  fields: [
    { key: 'width', label: 'Breite', min: 20, max: 200, step: 1 },
    { key: 'height', label: 'Höhe', min: 30, max: 300, step: 1 },
    { key: 'extra', label: 'Schräge', min: 0, max: 60, step: 0.5 },
    { key: 'radius', label: 'Eckenradius unten', min: 0, max: 50, step: 0.5 },
  ],
  defaults: {
    width: 45,
    height: 80,
    radius: 3,
    extra: 12,
    variant: '',
    hole: { mode: 'top', diameter: 5, margin: 4 },
    frame: { style: 'dots', inset: 2.5 },
  },
  normalize(p) {
    const q = clampFields(giftTag, p);
    q.extra = Math.min(q.extra, q.width / 2 - 1, q.height / 2);
    q.radius = Math.min(q.radius, q.width / 2, q.height / 2);
    return q;
  },
  size: (p) => ({ w: p.width, h: p.height }),
  outline: (p) => roundedPolygon(tagCorners(p, 0)),
  guide: (p, inset) => (p.width - 2 * inset < 2 || p.height - 2 * inset < 2 ? [] : roundedPolygon(tagCorners(p, inset))),
  anchors: (p) => rectAnchors(p.width, p.height),
  body: (p) => {
    const top = p.extra * 0.6;
    return { kind: 'rect', x: 0, y: top, w: p.width, h: p.height - top };
  },
};

// ---------------------------------------------------------------------------
// Weihnachtsornament: Kugel mit angesetzter Kappe
// ---------------------------------------------------------------------------

function ornamentCap(p: PartParams): { x: number; w: number; h: number } {
  const D = p.width;
  const holeNeed = p.hole.mode === 'none' ? 0 : p.hole.diameter + 2 * p.hole.margin;
  const w = Math.min(D * 0.8, Math.max(D * 0.26, holeNeed));
  const R = D / 2;
  const sag = R - Math.sqrt(Math.max(0, R * R - (w / 2) * (w / 2)));
  return { x: D / 2 - w / 2, w, h: p.extra + sag + Math.min(2, R / 4) };
}

const ornamentCache = new Map<string, Path>();

const ornament: TemplateDef = {
  id: 'ornament',
  name: 'Weihnachtsornament',
  hint: 'Kugel mit Kappe und Aufhängeloch',
  defaultText: 'Frohes\nFest',
  holeModes: ['top', 'none'],
  fields: [
    { key: 'width', label: 'Durchmesser', min: 30, max: 250, step: 1 },
    { key: 'extra', label: 'Kappenhöhe', min: 4, max: 40, step: 0.5 },
  ],
  defaults: {
    width: 70,
    height: 79,
    radius: 0,
    extra: 9,
    variant: '',
    hole: { mode: 'top', diameter: 3.5, margin: 2.5 },
    frame: { style: 'wave', inset: 3 },
  },
  normalize(p) {
    const q = clampFields(ornament, p);
    q.height = q.width + q.extra;
    return q;
  },
  size: (p) => ({ w: p.width, h: p.width + p.extra }),
  outline(p) {
    const cap = ornamentCap(p);
    const key = [p.width, p.extra, cap.w, cap.h].join('|');
    let path = ornamentCache.get(key);
    if (!path) {
      const R = p.width / 2;
      const ball = circle(R, p.extra + R, R);
      const capPath = roundedRect(cap.x, 0, cap.w, cap.h, Math.min(1.5, cap.w / 4, p.extra / 2));
      path = unite(ball, capPath);
      if (ornamentCache.size > 200) ornamentCache.clear();
      ornamentCache.set(key, path);
    }
    return path;
  },
  guide: (p, inset) => {
    const R = p.width / 2;
    return R - inset < 1 ? [] : circle(R, p.extra + R, R - inset);
  },
  anchors: (p) => diagAnchors(p.width / 2, p.extra + p.width / 2, p.width / 2, p.width / 2),
  body: (p) => ({ kind: 'ellipse', x: 0, y: p.extra, w: p.width, h: p.width }),
};

// ---------------------------------------------------------------------------
// Etikett: abgerundet, mit eingezogenen Ecken oder oval
// ---------------------------------------------------------------------------

const label: TemplateDef = {
  id: 'label',
  name: 'Etikett',
  hint: 'Für Gläser, Kisten und Geschenke',
  defaultText: 'Erdbeere\n2026',
  holeModes: ['none', 'left', 'right', 'top'],
  variants: [
    { value: 'notched', label: 'Eingezogene Ecken' },
    { value: 'rounded', label: 'Abgerundet' },
    { value: 'oval', label: 'Oval' },
  ],
  fields: [
    { key: 'width', label: 'Breite', min: 20, max: 300, step: 1 },
    { key: 'height', label: 'Höhe', min: 15, max: 200, step: 1 },
    { key: 'radius', label: 'Eckenradius', min: 0, max: 50, step: 0.5 },
  ],
  defaults: {
    width: 70,
    height: 40,
    radius: 5,
    extra: 0,
    variant: 'notched',
    hole: { mode: 'none', diameter: 4, margin: 3 },
    frame: { style: 'double', inset: 2 },
  },
  normalize(p) {
    const q = clampFields(label, p);
    if (!label.variants!.some((v) => v.value === q.variant)) q.variant = 'notched';
    const limit = q.variant === 'notched' ? 0.45 : 0.5;
    q.radius = Math.min(q.radius, q.width * limit, q.height * limit);
    return q;
  },
  size: (p) => ({ w: p.width, h: p.height }),
  outline(p) {
    if (p.variant === 'oval') return ellipse(p.width / 2, p.height / 2, p.width / 2, p.height / 2);
    if (p.variant === 'notched' && p.radius > 0.01) return notchedRect(p.width, p.height, p.radius);
    return roundedRect(0, 0, p.width, p.height, p.variant === 'notched' ? 0 : p.radius);
  },
  guide(p, inset) {
    const { width: w, height: h } = p;
    if (w - 2 * inset < 2 || h - 2 * inset < 2) return [];
    if (p.variant === 'oval') return ellipse(w / 2, h / 2, w / 2 - inset, h / 2 - inset);
    if (p.variant === 'notched' && p.radius > 0.01) {
      const k = Math.sqrt((p.radius + inset) ** 2 - inset ** 2);
      return 2 * k >= Math.min(w, h) - 1 ? [] : notchedRect(w, h, p.radius, inset);
    }
    return rectGuide(w, h, p.variant === 'notched' ? 0 : p.radius, inset);
  },
  anchors: (p) =>
    p.variant === 'oval'
      ? diagAnchors(p.width / 2, p.height / 2, p.width / 2, p.height / 2)
      : rectAnchors(p.width, p.height),
  body(p) {
    if (p.variant === 'oval') return { kind: 'ellipse', x: 0, y: 0, w: p.width, h: p.height };
    const k = p.radius * (p.variant === 'notched' ? 0.7 : 0.3);
    return { kind: 'rect', x: k, y: 0, w: p.width - 2 * k, h: p.height };
  },
};

// ---------------------------------------------------------------------------
// Pflanzstecker
// ---------------------------------------------------------------------------

const stake: TemplateDef = {
  id: 'stake',
  name: 'Pflanzstecker',
  hint: 'Schild mit Spitze zum Einstecken in die Erde',
  defaultText: 'Basilikum',
  holeModes: ['none'],
  fields: [
    { key: 'width', label: 'Breite', min: 20, max: 200, step: 1 },
    { key: 'height', label: 'Gesamthöhe', min: 40, max: 320, step: 1 },
    { key: 'extra', label: 'Schildhöhe', min: 10, max: 150, step: 1 },
    { key: 'radius', label: 'Eckenradius', min: 0, max: 30, step: 0.5 },
  ],
  defaults: {
    width: 70,
    height: 120,
    radius: 4,
    extra: 30,
    variant: '',
    hole: { mode: 'none', diameter: 4, margin: 3 },
    frame: { style: 'none', inset: 2 },
  },
  normalize(p) {
    const q = clampFields(stake, p);
    q.extra = Math.min(q.extra, q.height - 20);
    q.radius = Math.min(q.radius, q.extra / 2, q.width / 4);
    q.hole.mode = 'none';
    return q;
  },
  size: (p) => ({ w: p.width, h: p.height }),
  outline(p) {
    const { width: w, height: h, extra: e, radius: r } = p;
    const s = Math.min(7, w / 5); // halbe Breite des Stiels am Schild
    return roundedPolygon([
      { x: 0, y: 0, r },
      { x: w, y: 0, r },
      { x: w, y: e, r },
      { x: w / 2 + s, y: e, r: Math.min(2, r) },
      { x: w / 2, y: h, r: 0 },
      { x: w / 2 - s, y: e, r: Math.min(2, r) },
      { x: 0, y: e, r },
    ]);
  },
  guide: (p, inset) => rectGuide(p.width, p.extra, p.radius, inset),
  anchors: (p) => rectAnchors(p.width, p.extra),
  body: (p) => ({ kind: 'rect', x: p.radius * 0.3, y: 0, w: p.width - 0.6 * p.radius, h: p.extra }),
};

// ---------------------------------------------------------------------------
// Freie Umrisse aus der Motiv-Bibliothek (Stern, Herz, Tanne …)
// ---------------------------------------------------------------------------

interface FigureSpec {
  /** Kennung des Umrisses in SILHOUETTES. */
  fig: string;
  name: string;
  hint: string;
  text: string;
  width: number;
  /** Textbereich als Anteil an der Ausdehnung des Umrisses. */
  body: { kind: 'rect' | 'ellipse'; x: number; y: number; w: number; h: number };
  /**
   * Aufhängung: Punkt auf der Oberkante (Anteile). Mit `eyelet` wird dort eine Öse angesetzt,
   * sonst sitzt das Loch unterhalb dieses Punkts im Teil.
   */
  hang: { x: number; y: number; eyelet: boolean };
  hole?: boolean;
}

interface FigureGeom {
  outline: Path;
  size: { w: number; h: number };
  /** Verschiebung des Umrisses (durch die Öse wächst die Ausdehnung nach oben). */
  dy: number;
  figH: number;
  holes: HoleGeom[];
}

const figureCache = new Map<string, FigureGeom>();

function figureGeometry(spec: FigureSpec, p: PartParams): FigureGeom {
  const key = [spec.fig, p.width, p.hole.mode, p.hole.diameter, p.hole.margin].join('|');
  const hit = figureCache.get(key);
  if (hit) return hit;
  const u = silhouettePath(spec.fig);
  if (!u) throw new Error(`Unbekannter Umriss: ${spec.fig}`);
  const s = p.width / u.w;
  const W = p.width;
  const H = u.h * s;
  let outline = scaleTranslate(u.path, s, W / 2, H / 2);
  const holes: HoleGeom[] = [];
  let dy = 0;
  if (p.hole.mode === 'top') {
    const r = p.hole.diameter / 2;
    const hx = spec.hang.x * W;
    const hy = spec.hang.y * H;
    if (spec.hang.eyelet) {
      const R = r + p.hole.margin;
      const cy = hy + 0.3 * R;
      outline = unite(outline, circle(hx, cy, R));
      const b = bbox(outline);
      dy = -b.minY;
      outline = translatePath(outline, -b.minX, dy);
      holes.push({ cx: hx - b.minX, cy: cy + dy, r });
    } else {
      holes.push({ cx: hx, cy: hy + p.hole.margin + r, r });
    }
  }
  const b = bbox(outline);
  const geom: FigureGeom = { outline, size: { w: b.maxX - b.minX, h: b.maxY - b.minY }, dy, figH: H, holes };
  if (figureCache.size > 300) figureCache.clear();
  figureCache.set(key, geom);
  return geom;
}

function figureTemplate(spec: FigureSpec): TemplateDef {
  const def: TemplateDef = {
    id: `fig-${spec.fig}`,
    name: spec.name,
    hint: spec.hint,
    defaultText: spec.text,
    group: 'figur',
    noFrame: true,
    pad: 0.025,
    holeModes: ['top', 'none'],
    fields: [{ key: 'width', label: 'Breite', min: 20, max: 320, step: 1 }],
    defaults: {
      width: spec.width,
      height: spec.width,
      radius: 0,
      extra: 0,
      variant: '',
      hole: { mode: spec.hole === false ? 'none' : 'top', diameter: 3.5, margin: 2.5 },
      frame: { style: 'none', inset: 2 },
    },
    normalize(p) {
      const q = clampFields(def, p);
      q.frame.style = 'none';
      if (q.hole.mode !== 'top') q.hole.mode = 'none';
      q.height = figureGeometry(spec, q).size.h;
      return q;
    },
    size: (p) => figureGeometry(spec, p).size,
    outline: (p) => figureGeometry(spec, p).outline,
    guide: () => [],
    anchors: (p) => {
      const { w, h } = figureGeometry(spec, p).size;
      return rectAnchors(w, h);
    },
    holes: (p) => figureGeometry(spec, p).holes,
    body(p) {
      const g = figureGeometry(spec, p);
      const b = spec.body;
      let y = b.y * g.figH;
      const bottom = (b.y + b.h) * g.figH;
      const hole = g.holes[0];
      // Liegt das Loch im Teil, beginnt der Textbereich erst darunter.
      if (hole && !spec.hang.eyelet) y = Math.max(y, hole.cy + hole.r + 1.5);
      return { kind: b.kind, x: b.x * p.width, y: y + g.dy, w: b.w * p.width, h: Math.max(1, bottom - y) };
    },
  };
  return def;
}

const R = (x: number, y: number, w: number, h: number) => ({ kind: 'rect' as const, x, y, w, h });
const E = (x: number, y: number, w: number, h: number) => ({ kind: 'ellipse' as const, x, y, w, h });

const FIGURE_SPECS: FigureSpec[] = [
  { fig: 'star', name: 'Stern', hint: 'Fünfzackiger Stern mit Öse', text: 'Leni', width: 80, body: E(0.27, 0.32, 0.46, 0.46), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'heart', name: 'Herz', hint: 'Herz, Loch in der Kerbe', text: 'Anna\n& Ben', width: 80, body: R(0.16, 0.2, 0.68, 0.42), hang: { x: 0.5, y: 0.176, eyelet: false } },
  { fig: 'tree', name: 'Tanne', hint: 'Dreistufige Tanne mit Öse', text: 'Paul', width: 70, body: R(0.23, 0.64, 0.54, 0.22), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'treeSimple', name: 'Tanne schlicht', hint: 'Dreieckige Tanne mit Stamm', text: 'Frohes\nFest', width: 70, body: R(0.2, 0.52, 0.6, 0.32), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'bell', name: 'Glocke', hint: 'Glocke mit Klöppel', text: 'Advent', width: 70, body: R(0.24, 0.4, 0.52, 0.3), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'snowflake', name: 'Schneeflocke', hint: 'Kräftige Schneeflocke als Anhänger', text: '', width: 80, body: E(0.36, 0.36, 0.28, 0.28), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'snowman', name: 'Schneemann', hint: 'Schneemann mit Hut', text: 'Olaf', width: 55, body: E(0.08, 0.5, 0.84, 0.46), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'gingerbread', name: 'Lebkuchenmann', hint: 'Lebkuchenfigur, Loch im Kopf', text: 'Emil', width: 80, body: R(0.1, 0.37, 0.8, 0.15), hang: { x: 0.5, y: 0, eyelet: false } },
  { fig: 'stocking', name: 'Nikolausstiefel', hint: 'Stiefel mit Stulpe für den Namen', text: 'Mia', width: 60, body: R(0.04, 0.02, 0.56, 0.17), hang: { x: 0.32, y: 0, eyelet: true } },
  { fig: 'giftBox', name: 'Geschenk', hint: 'Päckchen mit Schleife', text: 'Für\ndich', width: 70, body: R(0.12, 0.48, 0.76, 0.44), hang: { x: 0.5, y: 0.03, eyelet: true } },
  { fig: 'angel', name: 'Engel', hint: 'Engel mit Flügeln, Loch im Kopf', text: 'Mia', width: 75, body: R(0.34, 0.62, 0.32, 0.3), hang: { x: 0.5, y: 0, eyelet: false } },
  { fig: 'house', name: 'Haus', hint: 'Haus mit Schornstein', text: 'Zuhause', width: 80, body: R(0.17, 0.5, 0.66, 0.42), hang: { x: 0.5, y: 0, eyelet: false } },
  { fig: 'cloud', name: 'Wolke', hint: 'Wolke, z. B. fürs Kinderzimmer', text: 'Emma', width: 90, body: R(0.14, 0.44, 0.72, 0.44), hang: { x: 0.5, y: 0, eyelet: false } },
  { fig: 'moon', name: 'Mond', hint: 'Mondsichel', text: '', width: 70, body: E(0.02, 0.3, 0.36, 0.4), hang: { x: 0.36, y: 0.02, eyelet: true }, hole: false },
  { fig: 'flower', name: 'Blume', hint: 'Blüte mit acht Blättern', text: 'Danke', width: 80, body: E(0.27, 0.27, 0.46, 0.46), hang: { x: 0.5, y: 0, eyelet: false }, hole: false },
  { fig: 'leaf', name: 'Blatt', hint: 'Spitzovales Blatt', text: 'Herbst', width: 55, body: E(0.14, 0.27, 0.72, 0.46), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'crown', name: 'Krone', hint: 'Krone mit drei Zacken', text: 'König', width: 80, body: R(0.1, 0.6, 0.8, 0.32), hang: { x: 0.5, y: 0, eyelet: true }, hole: false },
  { fig: 'bone', name: 'Hundeknochen', hint: 'Knochen als Hundemarke', text: 'Bello', width: 60, body: R(0.2, 0.3, 0.6, 0.4), hang: { x: 0.152, y: 0, eyelet: false } },
  { fig: 'catHead', name: 'Katzenkopf', hint: 'Katzenkopf als Marke oder Schild', text: 'Minka', width: 60, body: E(0.14, 0.4, 0.72, 0.5), hang: { x: 0.5, y: 0.24, eyelet: false } },
  { fig: 'egg', name: 'Osterei', hint: 'Ei, Loch oben', text: 'Frohe\nOstern', width: 60, body: E(0.12, 0.3, 0.76, 0.56), hang: { x: 0.5, y: 0, eyelet: false } },
  { fig: 'bunny', name: 'Hase', hint: 'Hasenkopf mit Ohren', text: 'Lotta', width: 60, body: E(0.1, 0.5, 0.8, 0.44), hang: { x: 0.5, y: 0.41, eyelet: false }, hole: false },
  { fig: 'pumpkin', name: 'Kürbis', hint: 'Kürbis mit Stiel', text: 'Boo!', width: 80, body: E(0.12, 0.34, 0.76, 0.56), hang: { x: 0.53, y: 0, eyelet: true }, hole: false },
  { fig: 'ghost', name: 'Gespenst', hint: 'Gespenst mit Wellensaum', text: 'Buh!', width: 60, body: R(0.14, 0.42, 0.72, 0.36), hang: { x: 0.5, y: 0, eyelet: false } },
  { fig: 'butterfly', name: 'Schmetterling', hint: 'Schmetterling als Dekoanhänger', text: '', width: 80, body: E(0.05, 0.1, 0.36, 0.4), hang: { x: 0.5, y: 0.1, eyelet: true }, hole: false },
  { fig: 'balloon', name: 'Luftballon', hint: 'Ballon mit Schnur', text: 'Hurra', width: 55, body: E(0.08, 0.1, 0.84, 0.56), hang: { x: 0.5, y: 0, eyelet: false }, hole: false },
  { fig: 'deciduous', name: 'Baum', hint: 'Laubbaum mit runder Krone', text: 'Garten', width: 80, body: E(0.12, 0.08, 0.76, 0.52), hang: { x: 0.5, y: 0, eyelet: false }, hole: false },
  { fig: 'drop', name: 'Tropfen', hint: 'Tropfenform mit Öse', text: 'Mama', width: 50, body: E(0.08, 0.42, 0.84, 0.52), hang: { x: 0.5, y: 0, eyelet: true } },
  { fig: 'shield', name: 'Wappen', hint: 'Wappenschild', text: 'FC\nDorf', width: 70, body: R(0.12, 0.08, 0.76, 0.56), hang: { x: 0.5, y: 0, eyelet: false }, hole: false },
  { fig: 'speech', name: 'Sprechblase', hint: 'Sprechblase für kurze Botschaften', text: 'Hallo!', width: 80, body: R(0.08, 0.06, 0.84, 0.62), hang: { x: 0.5, y: 0, eyelet: false }, hole: false },
];

const FIGURE_TEMPLATES = FIGURE_SPECS.map(figureTemplate);

export const TEMPLATES: TemplateDef[] = [keychain, sign, coasterRound, coasterHex, giftTag, ornament, bookmark, label, stake, ...FIGURE_TEMPLATES];

export function getTemplate(id: TemplateId): TemplateDef {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error(`Unbekannte Vorlage: ${id}`);
  return t;
}

/** Mittelpunkte und Radien der Löcher für die gewählte Position. */
export function holeGeometry(p: PartParams, size: { w: number; h: number }): HoleGeom[] {
  const r = p.hole.diameter / 2;
  const o = p.hole.margin + r; // Abstand Lochmitte -> Außenkante
  const { w, h } = size;
  switch (p.hole.mode) {
    case 'none':
      return [];
    case 'top':
      return [{ cx: w / 2, cy: o, r }];
    case 'bottom':
      return [{ cx: w / 2, cy: h - o, r }];
    case 'left':
      return [{ cx: o, cy: h / 2, r }];
    case 'right':
      return [{ cx: w - o, cy: h / 2, r }];
    case 'sides':
      return [
        { cx: o, cy: h / 2, r },
        { cx: w - o, cy: h / 2, r },
      ];
    case 'corners':
      return [
        { cx: o, cy: o, r },
        { cx: w - o, cy: o, r },
        { cx: w - o, cy: h - o, r },
        { cx: o, cy: h - o, r },
      ];
  }
}

/**
 * Textbereich: Körperfläche der Vorlage abzüglich Rahmentiefe, Löchern und
 * etwas Luft. Bei Ellipsen ist das die größte einbeschriebene Ellipse.
 */
export function fitArea(def: TemplateDef, p: PartParams, frameDepth: number): FitArea {
  const size = def.size(p);
  const b = def.body(p);
  const pad = Math.max(def.pad ? 1 : 1.5, Math.min(size.w, size.h) * (def.pad ?? 0.06)) + frameDepth;
  let x0 = b.x + pad;
  let y0 = b.y + pad;
  let x1 = b.x + b.w - pad;
  let y1 = b.y + b.h - pad;
  const holeBand = p.hole.margin + p.hole.diameter + Math.max(1, pad - frameDepth) * 0.8;
  const mode = def.holeModes.includes(p.hole.mode) ? p.hole.mode : 'none';
  if (mode === 'top') y0 = Math.max(y0, holeBand);
  if (mode === 'bottom') y1 = Math.min(y1, size.h - holeBand);
  if (mode === 'left' || mode === 'sides' || mode === 'corners') x0 = Math.max(x0, holeBand);
  if (mode === 'right' || mode === 'sides' || mode === 'corners') x1 = Math.min(x1, size.w - holeBand);
  const rx = Math.max(0.5, (x1 - x0) / 2);
  const ry = Math.max(0.5, (y1 - y0) / 2);
  return { kind: b.kind, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx, ry };
}
