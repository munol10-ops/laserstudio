import opentype, { type Font } from 'opentype.js';

export type FontCategory = 'Serif' | 'Sans' | 'Script' | 'Display' | 'Eigene';

export interface FontMeta {
  id: string;
  name: string;
  category: FontCategory;
  /** Dateiname unter public/fonts (nur mitgelieferte Schriften). */
  file?: string;
}

export interface LoadedFont extends FontMeta {
  font: Font;
  /** Versalhöhe als Anteil des Gevierts. */
  capRatio: number;
}

/** Mitgelieferte Schriften – alle unter SIL Open Font License 1.1 (siehe public/fonts/licenses). */
export const BUNDLED_FONTS: FontMeta[] = [
  { id: 'crimson-text', name: 'Crimson Text', category: 'Serif', file: 'CrimsonText-Regular.ttf' },
  { id: 'pt-serif', name: 'PT Serif', category: 'Serif', file: 'PT_Serif-Web-Regular.ttf' },
  { id: 'lato', name: 'Lato', category: 'Sans', file: 'Lato-Regular.ttf' },
  { id: 'poppins', name: 'Poppins', category: 'Sans', file: 'Poppins-Regular.ttf' },
  { id: 'fira-sans', name: 'Fira Sans', category: 'Sans', file: 'FiraSans-Regular.ttf' },
  { id: 'pacifico', name: 'Pacifico', category: 'Script', file: 'Pacifico-Regular.ttf' },
  { id: 'great-vibes', name: 'Great Vibes', category: 'Script', file: 'GreatVibes-Regular.ttf' },
  { id: 'abril-fatface', name: 'Abril Fatface', category: 'Display', file: 'AbrilFatface-Regular.ttf' },
  { id: 'bebas-neue', name: 'Bebas Neue', category: 'Display', file: 'BebasNeue-Regular.ttf' },
  { id: 'stardos-stencil', name: 'Stardos Stencil', category: 'Display', file: 'StardosStencil-Regular.ttf' },
];

export const DEFAULT_FONT_ID = 'lato';

export function parseFont(meta: FontMeta, data: ArrayBuffer): LoadedFont {
  const font = opentype.parse(data);
  if (!font.unitsPerEm || font.numGlyphs < 2) throw new Error('Die Datei enthält keine verwendbaren Glyphen.');
  let cap = font.tables.os2?.sCapHeight ?? 0;
  if (!(cap > 0)) {
    const idx = font.charToGlyphIndex('H');
    if (idx > 0) cap = font.charToGlyph('H').getBoundingBox().y2;
  }
  if (!(cap > 0)) cap = font.unitsPerEm * 0.7;
  return { ...meta, font, capRatio: cap / font.unitsPerEm };
}

/** Anzeigename aus der name-Tabelle der Schrift (für hochgeladene Dateien). */
export function fontDisplayName(font: Font, fallback: string): string {
  const names = font.names as Record<string, unknown>;
  const pick = (table: unknown): string | null => {
    if (!table || typeof table !== 'object') return null;
    for (const key of ['fullName', 'fontFamily']) {
      const entry = (table as Record<string, unknown>)[key];
      if (entry && typeof entry === 'object') {
        const values = Object.values(entry as Record<string, unknown>).filter((v): v is string => typeof v === 'string');
        const de = (entry as Record<string, unknown>)['de'];
        const en = (entry as Record<string, unknown>)['en'];
        const hit = (typeof de === 'string' && de) || (typeof en === 'string' && en) || values[0];
        if (hit) return hit;
      }
    }
    return null;
  };
  return pick(names) ?? pick(names['windows']) ?? pick(names['macintosh']) ?? pick(names['unicode']) ?? fallback;
}

export type FontLookup = (id: string) => LoadedFont | undefined;
