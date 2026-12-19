import { getTemplate } from '../templates';
import { DEFAULT_FONT_ID } from '../text/fonts';
import { DEFAULT_SERIES, WORKSPACES, newId, type Design, type Motif, type TemplateId, type TextBlock } from './types';

export function createTextBlock(partial: Partial<TextBlock> = {}): TextBlock {
  return {
    id: newId('text'),
    text: 'Text',
    fontId: DEFAULT_FONT_ID,
    size: 6,
    tracking: 0,
    lineHeight: 1.25,
    align: 'center',
    op: 'engrave',
    x: 0,
    y: 0,
    autoFit: true,
    curve: 'none',
    curveRadius: 0,
    weld: true,
    box: null,
    ...partial,
  };
}

export function createMotif(partial: Partial<Motif> = {}): Motif {
  return { id: newId('motif'), figure: 'star', x: 0, y: 0, size: 15, rotation: 0, op: 'engrave', ...partial };
}

/** Neuer Entwurf aus einer Vorlage, mittig auf der Laser-Arbeitsfläche. */
export function createDesign(templateId: TemplateId, text?: string): Design {
  const def = getTemplate(templateId);
  const part = def.normalize(structuredClone(def.defaults));
  const size = def.size(part);
  const ws = WORKSPACES.laser;
  return {
    version: 1,
    id: newId('design'),
    name: def.name,
    templateId,
    part,
    pos: { x: Math.round((ws.width - size.w) / 2), y: Math.round((ws.height - size.h) / 2) },
    texts: [createTextBlock({ text: text && text.trim() ? text : def.defaultText })],
    motifs: [],
    workspace: 'laser',
    series: { ...DEFAULT_SERIES },
  };
}
