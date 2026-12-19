/** Bearbeitungsart – wird im Export ausschließlich über die Farbe kodiert. */
export type Op = 'engrave' | 'score' | 'cut';

export const OP_LABEL: Record<Op, string> = {
  engrave: 'Gravieren',
  score: 'Ritzen',
  cut: 'Schneiden',
};

/** Farb-Konvention des Exports. */
export const OP_COLOR: Record<Op, string> = {
  cut: '#FF0000',
  score: '#0000FF',
  engrave: '#000000',
};

export type TemplateId =
  | 'keychain'
  | 'sign'
  | 'coasterRound'
  | 'coasterHex'
  | 'giftTag'
  | 'ornament'
  | 'bookmark'
  | 'label'
  | 'stake'
  /** Schnittformen aus der Motiv-Bibliothek, z. B. `fig-star`. */
  | `fig-${string}`;

export type HoleMode = 'none' | 'top' | 'bottom' | 'left' | 'right' | 'sides' | 'corners';

export const HOLE_LABEL: Record<HoleMode, string> = {
  none: 'Kein Loch',
  top: 'Oben',
  bottom: 'Unten',
  left: 'Links',
  right: 'Rechts',
  sides: 'Links + rechts',
  corners: 'Vier Ecken',
};

export type FrameStyle = 'none' | 'double' | 'deco' | 'wave' | 'dots' | 'laurel' | 'geo';

export const FRAME_LABEL: Record<FrameStyle, string> = {
  none: 'Ohne',
  double: 'Doppellinie',
  deco: 'Art-déco-Ecken',
  wave: 'Wellenrand',
  dots: 'Punktlinie',
  laurel: 'Lorbeer',
  geo: 'Geometrisch',
};

export interface HoleParams {
  mode: HoleMode;
  /** Lochdurchmesser in mm. */
  diameter: number;
  /** Steg zwischen Lochrand und Außenkante in mm. */
  margin: number;
}

export interface FrameParams {
  style: FrameStyle;
  /** Abstand des Rahmens von der Außenkante in mm. */
  inset: number;
}

export interface PartParams {
  /** Alle Längen in mm. */
  width: number;
  height: number;
  radius: number;
  /** Vorlagenspezifisches Zusatzmaß (z. B. Schräge, Kappenhöhe). */
  extra: number;
  /** Vorlagenspezifische Formvariante. */
  variant: string;
  hole: HoleParams;
  frame: FrameParams;
}

export type Align = 'left' | 'center' | 'right';

/** Textverlauf: gerade oder auf einem Kreisbogen (oben bzw. unten am Kreis). */
export type Curve = 'none' | 'top' | 'bottom';

export interface TextBlock {
  id: string;
  text: string;
  fontId: string;
  /** Versalhöhe in mm (Höhe eines Großbuchstabens). */
  size: number;
  /** Laufweite in Prozent der Schriftgröße (Geviert). */
  tracking: number;
  /** Zeilenabstand als Faktor der Schriftgröße (Geviert). */
  lineHeight: number;
  align: Align;
  op: Op;
  /** Versatz gegenüber der Mitte des Textbereichs der Vorlage in mm. */
  x: number;
  y: number;
  /** Größe automatisch so wählen, dass der Block in den Textbereich passt. */
  autoFit: boolean;
  curve: Curve;
  /** Radius der Grundlinie in mm bei Bogentext; 0 = automatisch aus der Vorlage. */
  curveRadius: number;
  /** Überlappende Buchstaben bei Schnitt- und Ritzkonturen zu einer Kontur vereinigen. */
  weld: boolean;
  /**
   * Eigenes Textfeld (Breite × Höhe in mm, mittig um die Position), in das „Einpassen“ den Block
   * legt. null = Textbereich der Vorlage. Fertige Vorlagen nutzen das, damit Text und Motiv
   * nebeneinander Platz haben.
   */
  box: { w: number; h: number } | null;
}

/** Schmuckmotiv aus der Motiv-Bibliothek. */
export interface Motif {
  id: string;
  /** Kennung der Figur (siehe src/art/figures.ts). */
  figure: string;
  /** Versatz der Motivmitte gegenüber der Mitte des Teils in mm. */
  x: number;
  y: number;
  /** Größere Kantenlänge des Motivs in mm. */
  size: number;
  /** Drehung in Grad im Uhrzeigersinn. */
  rotation: number;
  op: Op;
}

/** Serienfunktion: ein Teil je Name, im Raster auf der Arbeitsfläche. */
export interface SeriesParams {
  /** Namensliste, ein Name je Zeile. */
  names: string;
  /** Textblock, dessen Inhalt je Teil ersetzt wird (null = erster Block). */
  blockId: string | null;
  /** Abstand zwischen den Teilen in mm. */
  gap: number;
  /** Abstand zum Rand der Arbeitsfläche in mm. */
  margin: number;
}

export const DEFAULT_SERIES: SeriesParams = { names: '', blockId: null, gap: 3, margin: 5 };

export type WorkspaceId = 'laser' | 'print';

export interface Design {
  version: 1;
  id: string;
  name: string;
  templateId: TemplateId;
  part: PartParams;
  /** Lage der linken oberen Ecke des Teils auf der Arbeitsfläche in mm. */
  pos: { x: number; y: number };
  texts: TextBlock[];
  motifs: Motif[];
  workspace: WorkspaceId;
  series: SeriesParams;
}

export interface Workspace {
  id: WorkspaceId;
  label: string;
  width: number;
  height: number;
}

/**
 * Bearbeitungsflächen des xTool M2. Laser: 426 × 320 mm (10-/20-W-Modul).
 * Druckmodul: Die xTool-M2-FAQ nennt 300 × 284 mm als maximale Druckfläche.
 */
export const WORKSPACES: Record<WorkspaceId, Workspace> = {
  laser: { id: 'laser', label: 'Laser 426 × 320 mm', width: 426, height: 320 },
  print: { id: 'print', label: 'Druckmodul 300 × 284 mm', width: 300, height: 284 },
};

let idCounter = 0;
/** Eindeutige ID ohne crypto.randomUUID (im Heimnetz über http nicht verfügbar). */
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}
