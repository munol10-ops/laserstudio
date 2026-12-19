import { getFigure } from '../art/figures';
import { createTextBlock } from '../model/defaults';
import type { Align, Curve, Design, FrameStyle, Motif, Op, TextBlock, WorkspaceId } from '../model/types';
import { DEFAULT_SERIES, FRAME_LABEL, OP_LABEL, WORKSPACES, newId } from '../model/types';
import { TEMPLATES, getTemplate } from '../templates';

const KEY_DRAFTS = 'laserstudio.drafts.v1';
const KEY_CURRENT = 'laserstudio.current.v1';

export interface Draft {
  id: string;
  name: string;
  updatedAt: number;
  design: Design;
}

/** Teilmenge der Web-Storage-Schnittstelle (erleichtert das Testen). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/**
 * Prüft gespeicherte Daten und ergänzt fehlende Felder mit den Vorgaben der
 * Vorlage. Unbrauchbare Daten ergeben null statt eines Absturzes.
 */
export function sanitizeDesign(raw: unknown): Design | null {
  if (!isObj(raw)) return null;
  const def = TEMPLATES.find((t) => t.id === raw['templateId']);
  if (!def) return null;
  const d = def.defaults;
  const p = isObj(raw['part']) ? raw['part'] : {};
  const hole = isObj(p['hole']) ? p['hole'] : {};
  const frame = isObj(p['frame']) ? p['frame'] : {};
  const part = getTemplate(def.id).normalize({
    width: num(p['width'], d.width),
    height: num(p['height'], d.height),
    radius: num(p['radius'], d.radius),
    extra: num(p['extra'], d.extra),
    variant: str(p['variant'], d.variant),
    hole: {
      mode: oneOf(hole['mode'], def.holeModes, d.hole.mode),
      diameter: num(hole['diameter'], d.hole.diameter),
      margin: num(hole['margin'], d.hole.margin),
    },
    frame: {
      style: oneOf(frame['style'], Object.keys(FRAME_LABEL) as FrameStyle[], d.frame.style),
      inset: num(frame['inset'], d.frame.inset),
    },
  });
  const texts: TextBlock[] = (Array.isArray(raw['texts']) ? raw['texts'] : []).filter(isObj).map((t) => {
    const base = createTextBlock();
    return {
      id: str(t['id'], base.id),
      text: str(t['text'], ''),
      fontId: str(t['fontId'], base.fontId),
      size: Math.max(1, Math.min(150, num(t['size'], base.size))),
      tracking: Math.max(-20, Math.min(100, num(t['tracking'], 0))),
      lineHeight: Math.max(0.6, Math.min(3, num(t['lineHeight'], base.lineHeight))),
      align: oneOf(t['align'], ['left', 'center', 'right'] as Align[], 'center'),
      op: oneOf(t['op'], Object.keys(OP_LABEL) as Op[], 'engrave'),
      x: num(t['x'], 0),
      y: num(t['y'], 0),
      autoFit: t['autoFit'] !== false,
      curve: oneOf(t['curve'], ['none', 'top', 'bottom'] as Curve[], 'none'),
      curveRadius: Math.max(0, Math.min(500, num(t['curveRadius'], 0))),
      weld: t['weld'] !== false,
      box: isObj(t['box']) ? { w: Math.max(1, Math.min(500, num(t['box']['w'], 20))), h: Math.max(1, Math.min(500, num(t['box']['h'], 10))) } : null,
    };
  });
  const motifs: Motif[] = (Array.isArray(raw['motifs']) ? raw['motifs'] : [])
    .filter(isObj)
    .filter((m) => typeof m['figure'] === 'string' && !!getFigure(m['figure']))
    .slice(0, 60)
    .map((m) => ({
      id: str(m['id'], newId('motif')),
      figure: m['figure'] as string,
      x: num(m['x'], 0),
      y: num(m['y'], 0),
      size: Math.max(2, Math.min(300, num(m['size'], 15))),
      rotation: Math.max(-360, Math.min(360, num(m['rotation'], 0))),
      op: oneOf(m['op'], Object.keys(OP_LABEL) as Op[], 'engrave'),
    }));
  const sr = isObj(raw['series']) ? raw['series'] : {};
  const blockId = typeof sr['blockId'] === 'string' && texts.some((t) => t.id === sr['blockId']) ? sr['blockId'] : null;
  const pos = isObj(raw['pos']) ? raw['pos'] : {};
  return {
    version: 1,
    id: str(raw['id'], newId('design')),
    name: str(raw['name'], def.name).slice(0, 80) || def.name,
    templateId: def.id,
    part,
    pos: { x: num(pos['x'], 0), y: num(pos['y'], 0) },
    texts,
    motifs,
    workspace: oneOf(raw['workspace'], Object.keys(WORKSPACES) as WorkspaceId[], 'laser'),
    series: {
      names: str(sr['names'], '').slice(0, 20000),
      blockId,
      gap: Math.max(0, Math.min(50, num(sr['gap'], DEFAULT_SERIES.gap))),
      margin: Math.max(0, Math.min(100, num(sr['margin'], DEFAULT_SERIES.margin))),
    },
  };
}

function read(store: KeyValueStore, key: string): unknown {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function write(store: KeyValueStore, key: string, value: unknown): boolean {
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // Speicher voll oder gesperrt (privater Modus)
  }
}

export function loadDrafts(store: KeyValueStore): Draft[] {
  const raw = read(store, KEY_DRAFTS);
  if (!Array.isArray(raw)) return [];
  const out: Draft[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const design = sanitizeDesign(item['design']);
    if (!design) continue;
    out.push({ id: design.id, name: design.name, updatedAt: num(item['updatedAt'], 0), design });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Legt den Entwurf an oder überschreibt den mit derselben ID. */
export function saveDraft(store: KeyValueStore, design: Design, now = Date.now()): { drafts: Draft[]; ok: boolean } {
  const rest = loadDrafts(store).filter((d) => d.id !== design.id);
  const drafts = [{ id: design.id, name: design.name, updatedAt: now, design }, ...rest];
  const ok = write(store, KEY_DRAFTS, drafts);
  return { drafts: ok ? drafts : loadDrafts(store), ok };
}

export function deleteDraft(store: KeyValueStore, id: string): Draft[] {
  const drafts = loadDrafts(store).filter((d) => d.id !== id);
  write(store, KEY_DRAFTS, drafts);
  return drafts;
}

/** Arbeitsstand, der beim nächsten Start wieder geöffnet wird. */
export function loadCurrent(store: KeyValueStore): Design | null {
  return sanitizeDesign(read(store, KEY_CURRENT));
}

export function saveCurrent(store: KeyValueStore, design: Design): boolean {
  return write(store, KEY_CURRENT, design);
}

export function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
