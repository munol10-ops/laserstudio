// Minimale Typen für opentype.js 2.x (das Paket liefert keine eigenen Typdefinitionen).
declare module 'opentype.js' {
  export type PathCommand =
    | { type: 'M'; x: number; y: number }
    | { type: 'L'; x: number; y: number }
    | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
    | { type: 'Q'; x1: number; y1: number; x: number; y: number }
    | { type: 'Z' };

  export interface Path {
    commands: PathCommand[];
  }

  export interface Glyph {
    index: number;
    name: string | null;
    unicode?: number;
    advanceWidth?: number;
    getPath(x?: number, y?: number, fontSize?: number): Path;
    getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
  }

  export interface Font {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    numGlyphs: number;
    names: Record<string, unknown>;
    tables: { os2?: { sCapHeight?: number }; [key: string]: unknown };
    charToGlyphIndex(char: string): number;
    charToGlyph(char: string): Glyph;
    stringToGlyphs(text: string, options?: unknown): Glyph[];
    getKerningValue(left: Glyph, right: Glyph): number;
  }

  export function parse(buffer: ArrayBuffer, options?: unknown): Font;

  const opentype: { parse: typeof parse };
  export default opentype;
}
