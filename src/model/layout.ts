import { fitArea, getTemplate } from '../templates';
import { frameDepth } from '../templates/frames';
import type { Design, PartParams, TemplateId } from './types';

/** Textbereich einer Form, Mitte relativ zur Mitte des Teils (mm). */
export function fitOf(templateId: TemplateId, raw: PartParams): { cx: number; cy: number; rx: number; ry: number } {
  const def = getTemplate(templateId);
  const part = def.normalize(raw);
  const size = def.size(part);
  const fit = fitArea(def, part, frameDepth(part.frame.style, part.frame.inset, size));
  return { cx: fit.cx - size.w / 2, cy: fit.cy - size.h / 2, rx: fit.rx, ry: fit.ry };
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Übernimmt neue Maße, Loch- oder Rahmeneinstellungen und zieht die Anordnung mit: Motive,
 * Textfelder und Textversatz behalten ihre Lage im Verhältnis zum Textbereich der Form.
 */
export function adaptLayout(design: Design, part: PartParams): Design {
  const next = { ...design, part };
  const plain = design.motifs.length === 0 && design.texts.every((t) => !t.box && t.x === 0 && t.y === 0);
  if (plain) return next;
  const a = fitOf(design.templateId, design.part);
  const b = fitOf(design.templateId, part);
  const kx = a.rx > 0 ? b.rx / a.rx : 1;
  const ky = a.ry > 0 ? b.ry / a.ry : 1;
  if (!Number.isFinite(kx) || !Number.isFinite(ky) || kx <= 0 || ky <= 0) return next;
  const same = Math.abs(kx - 1) < 1e-9 && Math.abs(ky - 1) < 1e-9 && Math.abs(a.cx - b.cx) < 1e-9 && Math.abs(a.cy - b.cy) < 1e-9;
  if (same) return next;
  const k = Math.min(kx, ky);
  return {
    ...next,
    texts: design.texts.map((t) => ({
      ...t,
      x: r2(t.x * kx),
      y: r2(t.y * ky),
      box: t.box ? { w: r2(t.box.w * kx), h: r2(t.box.h * ky) } : null,
    })),
    motifs: design.motifs.map((m) => ({
      ...m,
      x: r2(b.cx + (m.x - a.cx) * kx),
      y: r2(b.cy + (m.y - a.cy) * ky),
      size: r2(m.size * k),
    })),
  };
}
