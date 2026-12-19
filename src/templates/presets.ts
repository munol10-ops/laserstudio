/**
 * Fertige Vorlagen: Form + Anordnung von Text und Motiven. Die Anordnung wird beim Anlegen aus dem
 * Textbereich der Form berechnet; der Entwurf danach ist ein normaler, frei bearbeitbarer Entwurf.
 */
import { figurePath } from '../art/figures';
import { createDesign, createMotif, createTextBlock } from '../model/defaults';
import { WORKSPACES, type Curve, type Design, type FrameStyle, type HoleMode, type Motif, type Op, type PartParams, type TemplateId, type TextBlock } from '../model/types';
import { DEFAULT_FONT_ID } from '../text/fonts';
import { TEMPLATES, fitArea, getTemplate } from './index';
import { frameDepth } from './frames';

export type PresetCat = 'weihnachten' | 'feier' | 'liebe' | 'kind' | 'zuhause' | 'kueche' | 'garten' | 'tiere' | 'basis';

export const PRESET_CATS: { id: PresetCat; label: string }[] = [
  { id: 'weihnachten', label: 'Weihnachten & Winter' },
  { id: 'feier', label: 'Geburtstag & Feiern' },
  { id: 'liebe', label: 'Hochzeit & Liebe' },
  { id: 'kind', label: 'Baby, Kind & Feste' },
  { id: 'zuhause', label: 'Zuhause & Schilder' },
  { id: 'kueche', label: 'Küche & Vorrat' },
  { id: 'garten', label: 'Garten & Natur' },
  { id: 'tiere', label: 'Tiere' },
  { id: 'basis', label: 'Grundformen' },
];

/** Anordnung von Haupttext und Motiv im Textbereich der Form. */
type Layout =
  | { kind: 'text' }
  /** Motiv oben, Text darunter. */
  | { kind: 'stack'; fig: string }
  /** Motiv links, Text rechts daneben. */
  | { kind: 'side'; fig: string }
  /** Motiv links und rechts, Text dazwischen. */
  | { kind: 'pair'; fig: string }
  /**
   * Text auf dem Bogen oben, Motiv in der Mitte, optional zweiter Text auf dem Bogen unten.
   * nameBelow: Der Spruch oben bleibt stehen, die Eingabe (Name) ersetzt den unteren Text.
   */
  | { kind: 'arc'; fig?: string; bottom?: string; nameBelow?: boolean }
  /** Kranz außen, Text innen. */
  | { kind: 'ring'; fig: string }
  /** Nur ein Motiv, mittig; k = Anteil am Textbereich. */
  | { kind: 'motif'; fig: string; k: number }
  /** Kleine Zeile über dem Haupttext. */
  | { kind: 'lines'; small: string };

/** Zusätzliches Motiv in mm relativ zur Mitte des Teils. */
interface Extra {
  fig: string;
  x: number;
  y: number;
  s: number;
  rot?: number;
  op?: Op;
}

export interface Preset {
  id: string;
  name: string;
  cat: PresetCat;
  shape: TemplateId;
  /** Haupttext; er wird durch die Eingabe in der Galerie ersetzt. Leer = Vorlage ohne Text. */
  text: string;
  layout: Layout;
  font?: string;
  part?: Partial<Pick<PartParams, 'width' | 'height' | 'radius' | 'extra' | 'variant'>>;
  hole?: HoleMode;
  frame?: FrameStyle;
  inset?: number;
  extra?: Extra[];
  /** Bearbeitungsart der Motive (Vorgabe Gravieren). */
  motifOp?: Op;
  /** Einzeiligen Haupttext Buchstabe für Buchstabe untereinander setzen (Lesezeichen). */
  stacked?: boolean;
}

interface Opts extends Omit<Preset, 'id' | 'name' | 'cat' | 'shape' | 'text' | 'layout'> {}

const T: Layout = { kind: 'text' };
const ST = (fig: string): Layout => ({ kind: 'stack', fig });
const SD = (fig: string): Layout => ({ kind: 'side', fig });
const PR = (fig: string): Layout => ({ kind: 'pair', fig });
const AR = (fig?: string, bottom?: string): Layout => ({ kind: 'arc', fig, bottom });
/** Bogen oben fest, Name unten. */
const AN = (fig: string, bottom: string): Layout => ({ kind: 'arc', fig, bottom, nameBelow: true });
const RG = (fig = 'wreath'): Layout => ({ kind: 'ring', fig });
const MO = (fig: string, k = 0.9): Layout => ({ kind: 'motif', fig, k });
const LN = (small: string): Layout => ({ kind: 'lines', small });

const list: Preset[] = [];
function add(cat: PresetCat, id: string, name: string, shape: TemplateId, text: string, layout: Layout, opts: Opts = {}): void {
  list.push({ id, name, cat, shape, text, layout, ...opts });
}

const SCRIPT = 'pacifico';
const FINE = 'great-vibes';
const SERIF = 'crimson-text';
const BOLD = 'abril-fatface';
const CAPS = 'bebas-neue';

// --- Weihnachten & Winter ---------------------------------------------------
{
  const w = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('weihnachten', `w-${id}`, name, shape, text, layout, o);
  w('kugel-flocke', 'Kugel mit Schneeflocke', 'ornament', 'Emma', ST('snowflake2'));
  w('kugel-stern', 'Kugel „Frohe Weihnachten“', 'ornament', 'Frohe Weihnachten', AR('star', '2026'));
  w('kugel-baby', 'Kugel „Erstes Weihnachten“', 'ornament', 'Mein erstes Weihnachten', AN('feet', 'Mia 2026'));
  w('kugel-ilex', 'Kugel mit Ilex', 'ornament', 'Familie Weber', ST('holly'), { font: SCRIPT });
  w('kugel-kranz', 'Kugel mit Kranz', 'ornament', 'Noël', RG(), { font: FINE });
  w('kugel-welle', 'Kugel mit Wellenrand', 'ornament', 'Frohes\nFest', T, { frame: 'wave', font: SERIF });
  w('stern-name', 'Stern mit Name', 'fig-star', 'Leni', T, { font: SCRIPT });
  w('stern-jahr', 'Stern mit Jahreszahl', 'fig-star', '2026', T, { font: BOLD });
  w('tanne-name', 'Tanne mit Sternen', 'fig-tree', 'Paul', T, { extra: [{ fig: 'star', x: 0, y: -21, s: 7 }, { fig: 'star', x: 0, y: 2, s: 9 }] });
  w('tanne-schlicht', 'Tanne schlicht', 'fig-treeSimple', 'Frohes\nFest', T, { extra: [{ fig: 'sparkle', x: 0, y: -14, s: 10 }] });
  w('glocke', 'Glocke', 'fig-bell', 'Advent', T, { font: SERIF });
  w('glocke-ilex', 'Glocke mit Ilex', 'fig-bell', 'Lukas', T, { extra: [{ fig: 'holly', x: 0, y: -15, s: 15 }] });
  w('flocke', 'Schneeflocke als Anhänger', 'fig-snowflake', '', T);
  w('schneemann', 'Schneemann', 'fig-snowman', 'Olaf', T, { extra: [{ fig: 'dot', x: -6.3, y: -17, s: 2.6 }, { fig: 'dot', x: 6.3, y: -17, s: 2.6 }] });
  w('lebkuchen', 'Lebkuchenmann', 'fig-gingerbread', 'Emil', T, {
    extra: [{ fig: 'dot', x: -5.3, y: -29.5, s: 2.6 }, { fig: 'dot', x: 5.3, y: -29.5, s: 2.6 }, { fig: 'dot', x: 0, y: 6, s: 3 }, { fig: 'dot', x: 0, y: 14, s: 3 }],
  });
  w('stiefel', 'Nikolausstiefel', 'fig-stocking', 'Mia', T, { extra: [{ fig: 'snowflake1', x: -10.9, y: -1, s: 19 }] });
  w('geschenk', 'Geschenk', 'fig-giftBox', 'Für\ndich', T, { font: SCRIPT });
  w('engel', 'Engel', 'fig-angel', 'Mia', T);
  w('tag-stern', 'Anhänger mit Stern', 'giftTag', 'Für Oma', ST('star'));
  w('tag-tanne', 'Anhänger mit Tanne', 'giftTag', 'Frohes\nFest', ST('tree'));
  w('tag-flocke', 'Anhänger mit Schneeflocke', 'giftTag', 'Jonas', ST('snowflake1'), { frame: 'dots' });
  w('tag-ilex', 'Anhänger mit Ilex', 'giftTag', 'Von Herzen', ST('holly'), { font: FINE });
  w('tag-geschenk', 'Anhänger mit Geschenk', 'giftTag', 'Für dich', ST('gift'));
  w('tag-kerze', 'Anhänger mit Kerze', 'giftTag', 'Advent', ST('candle'), { font: SERIF });
  w('tag-zucker', 'Anhänger mit Zuckerstange', 'giftTag', 'Süße\nGrüße', ST('candyCane'), { font: SCRIPT });
  w('tag-engel', 'Anhänger mit Engel', 'giftTag', 'Schutzengel', ST('angel'), { font: FINE });
  w('unter-flocke', 'Untersetzer Schneeflocke', 'coasterRound', '', MO('snowflake3', 0.95));
  w('unter-kranz', 'Untersetzer mit Kranz', 'coasterRound', 'Familie\nSchmidt', RG(), { font: SERIF });
  w('unter-gluehwein', 'Untersetzer „Glühwein“', 'coasterRound', 'Glühwein', AR('cup', 'Zeit'));
  w('unter-stern', 'Untersetzer „Frohe Weihnachten“', 'coasterRound', 'Frohe Weihnachten', AR('snowflake2'), { frame: 'double', inset: 2 });
  w('unter-hex-tanne', 'Sechseck mit Tanne', 'coasterHex', 'Advent', ST('tree'), { frame: 'deco' });
  w('unter-hex-glocke', 'Sechseck „Stille Nacht“', 'coasterHex', 'Stille Nacht', ST('bell'), { font: FINE });
  w('schild-frohe', 'Schild „Frohe Weihnachten“', 'sign', 'Frohe Weihnachten', PR('holly'), { font: FINE, part: { width: 170, height: 50 } });
  w('schild-familie', 'Winterschild Familie', 'sign', 'Familie Müller', PR('snowflake1'), { frame: 'double' });
  w('platz-stern', 'Platzkarte mit Stern', 'label', 'Opa Heinz', SD('star'));
  w('platz-tanne', 'Platzkarte mit Tanne', 'label', 'Tante Eva', SD('treeSimple'), { part: { variant: 'rounded' } });
  w('etikett-nikolaus', 'Etikett Nikolaus', 'label', 'Nikolaus', SD('stocking'));
  w('etikett-schneemann', 'Etikett Winterzauber', 'label', 'Winterzauber', SD('snowman'), { font: SCRIPT });
  w('lesezeichen', 'Lesezeichen Winter', 'bookmark', 'Winter\nlese\nzeit', ST('snowflake2'));
  w('key-tanne', 'Schlüsselanhänger Tanne', 'keychain', 'Lena', SD('tree'));
  w('advent-zahl', 'Adventszahl (Serie 1–24)', 'coasterRound', '24', T, { part: { width: 45 }, hole: 'top', frame: 'double', inset: 1.5, font: BOLD });
  w('neujahr', 'Untersetzer „Prosit Neujahr“', 'coasterRound', 'Prosit Neujahr', AR('sparkle', '2027'));
  w('klee', 'Untersetzer „Viel Glück“', 'coasterRound', 'Viel Glück', AR('clover'));
  w('hufeisen', 'Anhänger „Viel Glück“', 'giftTag', 'Viel\nGlück', ST('horseshoe'));
}

// --- Geburtstag & Feiern ----------------------------------------------------
{
  const g = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('feier', `g-${id}`, name, shape, text, layout, o);
  g('tag-torte', 'Anhänger mit Torte', 'giftTag', 'Alles\nGute', ST('cake'));
  g('unter-happy', 'Untersetzer „Happy Birthday“', 'coasterRound', 'Happy Birthday', AN('cake', 'Lena'));
  g('ballon', 'Luftballon mit Zahl', 'fig-balloon', 'Hurra\n30', T, { font: BOLD });
  g('krone', 'Krone', 'fig-crown', 'Geburtstagskind', T);
  g('zahl', 'Sechseck mit Zahl', 'coasterHex', '40', ST('balloon'), { font: BOLD });
  g('cupcake', 'Etikett mit Cupcake', 'label', 'Für Marie', SD('cupcake'), { font: SCRIPT });
  g('prost', 'Bierdeckel „Prost“', 'coasterRound', 'Prost', ST('beer'), { font: CAPS });
  g('wein', 'Untersetzer „Weinzeit“', 'coasterRound', 'Weinzeit', AR('wineGlass'));
  g('feierabend', 'Sechseck „Feierabend“', 'coasterHex', 'Feierabend', ST('beer'));
  g('abi', 'Untersetzer Abschluss', 'coasterRound', 'Abitur 2027', AR('gradCap', 'Geschafft'));
  g('lehrer', 'Anhänger „Danke“ mit Apfel', 'giftTag', 'Danke', ST('apple'), { font: SCRIPT });
  g('musik', 'Schlüsselanhänger Musik', 'keychain', 'Chor', SD('note'));
  g('spitze', 'Stern „Du bist spitze“', 'fig-star', 'Du bist\nspitze', T);
  g('sprech', 'Sprechblase „Danke!“', 'fig-speech', 'Danke!', T, { font: SCRIPT });
  g('koenigin', 'Schild mit Kronen', 'sign', 'Königin des Tages', PR('crown'), { part: { width: 150, height: 45 } });
  g('diamant', 'Anhänger mit Diamant', 'giftTag', 'Für die\nBeste', ST('gem'));
  g('bar', 'Schild „Hausbar“', 'sign', 'Hausbar', PR('wineGlass'), { frame: 'deco', font: BOLD });
  g('rakete', 'Untersetzer Rakete', 'coasterRound', 'Guten Rutsch', AR('rocket'));
  g('fuer-von', 'Anhänger „Für …“', 'giftTag', 'Papa', LN('Für'), { frame: 'dots', font: SCRIPT });
}

// --- Hochzeit & Liebe -------------------------------------------------------
{
  const l = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('liebe', `l-${id}`, name, shape, text, layout, o);
  l('unter-ringe', 'Untersetzer mit Ringen', 'coasterRound', 'Anna & Ben', AR('rings', '12.06.2027'), { font: SERIF });
  l('herz-namen', 'Herz mit Namen', 'fig-heart', 'Anna\n& Ben', T, { font: FINE });
  l('platz', 'Platzkarte mit Herz', 'label', 'Julia', SD('heart'), { font: FINE });
  l('gast', 'Gastgeschenk „Danke“', 'giftTag', 'Danke', ST('heart'), { font: FINE, frame: 'dots' });
  l('mr-mrs', 'Schild „Mr & Mrs“', 'sign', 'Mr & Mrs', PR('heart'), { font: FINE, frame: 'double' });
  l('kranz', 'Monogramm im Kranz', 'coasterRound', 'A & B', RG(), { font: SERIF });
  l('tisch', 'Tischnummer (Serie)', 'sign', 'Tisch 1', PR('branch'), { part: { width: 110, height: 60 }, font: SERIF });
  l('valentin', 'Herz „Ich liebe dich“', 'fig-heart', 'Ich liebe\ndich', T, { font: SCRIPT });
  l('jahrestag', 'Etikett Jahrestag', 'label', 'Seit 2020', SD('heart'), { part: { variant: 'rounded' } });
  l('key-herz', 'Schlüsselanhänger Herz', 'keychain', 'Schatz', SD('heart'), { font: SCRIPT });
  l('taufe', 'Untersetzer Taufe', 'coasterRound', 'Zur Taufe', AN('cross', 'Mia 2027'), { font: SERIF });
  l('kommunion', 'Untersetzer Kommunion', 'coasterRound', 'Kommunion', AN('fish', 'Paul 2027'), { font: SERIF });
  l('anker', 'Untersetzer „Mein Anker“', 'coasterRound', 'Mein Anker', AR('anchor'));
  l('oma', 'Herz „Beste Oma“', 'fig-heart', 'Beste\nOma', T, { font: BOLD });
  l('hex-ringe', 'Sechseck mit Ringen', 'coasterHex', 'Ja!', ST('rings'), { font: FINE, frame: 'double' });
}

// --- Baby, Kind & Feste -----------------------------------------------------
{
  const k = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('kind', `k-${id}`, name, shape, text, layout, o);
  k('wolke', 'Wolke mit Name', 'fig-cloud', 'Emma', T, { font: SCRIPT });
  k('fuesse', 'Geburtsscheibe mit Füßchen', 'coasterRound', 'Mia', AR('feet', '12.05.2027'));
  k('mond', 'Mond mit Stern', 'fig-moon', '', T, { extra: [{ fig: 'star', x: -15, y: 15, s: 15 }] });
  k('meilenstein', 'Meilenstein (Serie)', 'coasterRound', '1 Monat', ST('moonStar'), { part: { width: 80 } });
  k('zimmer-rakete', 'Türschild mit Rakete', 'sign', 'Leons Zimmer', SD('rocket'));
  k('zimmer-krone', 'Türschild mit Krone', 'sign', 'Emmas Reich', SD('crown'), { font: SCRIPT });
  k('garderobe', 'Garderobenschild Boot', 'label', 'Finn', SD('sailboat'));
  k('ranzen', 'Ranzenanhänger Rakete', 'keychain', 'Noah', SD('rocket'));
  k('schulkind', 'Stern „Schulkind“', 'fig-star', 'Schulkind\n2027', T);
  k('flasche', 'Etikett Fläschchen', 'label', 'Mia', SD('bottle'), { part: { variant: 'rounded' } });
  k('ei', 'Osterei mit Zickzack', 'fig-egg', 'Lotta', T, { extra: [{ fig: 'sparkle', x: -9, y: 22, s: 5 }, { fig: 'sparkle', x: 9, y: 22, s: 5 }, { fig: 'sparkle', x: 0, y: 27, s: 5 }] });
  k('hase-tag', 'Anhänger mit Hase', 'giftTag', 'Frohe\nOstern', ST('bunny'));
  k('ostern', 'Untersetzer „Frohe Ostern“', 'coasterRound', 'Frohe Ostern', AR('egg'));
  k('geist', 'Gespenst mit Augen', 'fig-ghost', 'Buh!', T, { extra: [{ fig: 'dot', x: -7, y: -15, s: 5 }, { fig: 'dot', x: 7, y: -15, s: 5 }] });
  k('halloween-schild', 'Schild „Süßes oder Saures“', 'sign', 'Süßes oder Saures', PR('bat'));
  k('halloween-tag', 'Anhänger mit Kürbis', 'giftTag', 'Happy\nHalloween', ST('pumpkin'));
  k('schmetterling', 'Garderobenschild Schmetterling', 'label', 'Ida', SD('butterfly'), { font: SCRIPT });
}

// --- Zuhause & Schilder -----------------------------------------------------
{
  const z = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('zuhause', `z-${id}`, name, shape, text, layout, o);
  z('haus', 'Türschild mit Haus', 'sign', 'Familie Schmidt', SD('house'));
  z('nummer', 'Hausnummer', 'coasterHex', '12', T, { frame: 'double', font: BOLD });
  z('willkommen', 'Schild „Willkommen“', 'sign', 'Willkommen', PR('branch'), { font: FINE, part: { width: 170, height: 55 } });
  z('wlan', 'WLAN-Schild', 'sign', 'Gast-WLAN', SD('wifi'), { part: { width: 120, height: 55 } });
  z('key-schluessel', 'Schlüsselanhänger Schlüssel', 'keychain', 'Keller', SD('key'), { part: { width: 70 } });
  z('key-haus', 'Schlüsselanhänger Haus', 'keychain', 'Zuhause', SD('house'), { part: { width: 70 } });
  z('werkstatt', 'Schild „Werkstatt“', 'sign', 'Werkstatt', PR('gear'), { font: CAPS });
  z('hammer', 'Schlüsselanhänger Hammer', 'keychain', 'Papa', SD('hammer'));
  z('stoeren', 'Schild „Bitte nicht stören“', 'sign', 'Bitte nicht stören', T, { frame: 'double' });
  z('camper', 'Schlüsselanhänger Zelt', 'keychain', 'Camper', SD('tent'), { part: { width: 70 } });
  z('berge', 'Untersetzer Berge', 'coasterRound', 'Die Berge rufen', AR('mountain'));
  z('kompass', 'Untersetzer Kompass', 'coasterRound', 'Heimat', AR('compass'));
  z('moin', 'Untersetzer „Moin“', 'coasterRound', 'Moin', ST('anchor'), { font: CAPS });
  z('buch', 'Lesezeichen mit Buch', 'bookmark', 'Lies\nmich', ST('book'));
  z('lese-stern', 'Lesezeichen mit Stern', 'bookmark', 'Emma', ST('star'), { frame: 'double', inset: 2, stacked: true });
  z('lese-zweig', 'Lesezeichen mit Zweig', 'bookmark', 'Ruhe', ST('branch'), { font: SERIF, stacked: true });
  z('lese-herz', 'Lesezeichen mit Herz', 'bookmark', 'Anna', ST('heart'), { font: SCRIPT, stacked: true });
  z('eigentum', 'Etikett „Gehört …“', 'label', 'Max', LN('Gehört'), { part: { variant: 'rounded' }, frame: 'double' });
  z('wc', 'Türschild rund', 'coasterRound', 'WC', T, { part: { width: 70 }, frame: 'double', font: BOLD });
  z('ort', 'Schild mit Ortsmarke', 'sign', 'Ferienhaus', SD('pin'));
  z('pfeil', 'Wegweiser', 'sign', 'Garten', SD('arrow'), { part: { width: 120, height: 40 }, font: CAPS });
  z('wappen', 'Wappen mit Blitz', 'fig-shield', 'Team', ST('bolt'), { font: CAPS });
}

// --- Küche & Vorrat ---------------------------------------------------------
{
  const k = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('kueche', `ku-${id}`, name, shape, text, layout, o);
  k('kaffee', 'Etikett Kaffee', 'label', 'Kaffee', SD('cup'));
  k('tee', 'Etikett oval', 'label', 'Tee', T, { part: { variant: 'oval' }, font: SCRIPT, frame: 'double' });
  k('mehl', 'Vorratsetikett', 'label', 'Mehl', T, { part: { variant: 'rounded' }, font: BOLD });
  k('honig', 'Etikett Honig', 'label', 'Honig', T, { part: { variant: 'oval' }, font: SERIF, frame: 'dots' });
  k('pause', 'Untersetzer „Kaffeepause“', 'coasterRound', 'Kaffeepause', AR('cup'));
  k('hausgemacht', 'Rundes Etikett „Hausgemacht“', 'coasterRound', 'Hausgemacht', AR('heart', 'mit Liebe'), { part: { width: 60 } });
  k('flasche', 'Flaschenanhänger', 'giftTag', 'Selbst\ngemacht', ST('wineBottle'));
  k('kueche', 'Schild „Küche“', 'sign', 'Küche', SD('cup'), { part: { width: 120, height: 45 } });
  k('apfel', 'Etikett Apfelmus', 'label', 'Apfelmus', SD('apple'));
  k('bier', 'Etikett Hausbräu', 'label', 'Hausbräu', SD('beer'), { part: { variant: 'rounded' } });
}

// --- Garten & Natur ---------------------------------------------------------
{
  const g = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('garten', `ga-${id}`, name, shape, text, layout, o);
  g('stecker-pflanze', 'Pflanzstecker mit Pflanze', 'stake', 'Tomaten', SD('plant'));
  g('stecker-tulpe', 'Pflanzstecker mit Tulpe', 'stake', 'Tulpen', SD('tulip'));
  g('stecker-blatt', 'Pflanzstecker mit Blatt', 'stake', 'Minze', SD('leaf'), { font: SCRIPT });
  g('garten', 'Schild „Mein Garten“', 'sign', 'Mein Garten', PR('tulip'));
  g('sonne', 'Untersetzer Sonne', 'coasterRound', 'Sommer', AR('sun'));
  g('kaktus', 'Etikett Kaktus', 'label', 'Nicht gießen', SD('cactus'));
  g('bienen', 'Sechseck „Bienenwiese“', 'coasterHex', 'Bienenwiese', ST('flower'));
  g('baum', 'Untersetzer Baum', 'coasterRound', 'Unser Garten', AR('deciduous'));
  g('wolke', 'Etikett Wetter', 'label', 'Regenwasser', SD('cloud'));
  g('tropfen', 'Tropfen „Gießen“', 'fig-drop', 'Gießen', T);
}

// --- Tiere ------------------------------------------------------------------
{
  const t = (id: string, name: string, shape: TemplateId, text: string, layout: Layout, o: Opts = {}) => add('tiere', `t-${id}`, name, shape, text, layout, o);
  t('pfote-unter', 'Untersetzer mit Pfote', 'coasterRound', 'Hier wohnt Bello', AR('paw'));
  t('schild', 'Schild „Hier wacht …“', 'sign', 'Hier wacht Bello', SD('paw'));
  t('key-pfote', 'Schlüsselanhänger Pfote', 'keychain', 'Luna', SD('paw'));
  t('napf', 'Etikett Futter', 'label', 'Futter', SD('bone'));
  t('key-katze', 'Schlüsselanhänger Katze', 'keychain', 'Minka', SD('catHead'));
  t('fisch', 'Etikett Fisch', 'label', 'Aquarium', SD('fish'));
  t('katze-unter', 'Sechseck mit Katze', 'coasterHex', 'Miau', ST('catHead'), { font: SCRIPT });
}

// --- Grundformen: jede Form mit ihrem Vorgabetext ----------------------------
for (const def of TEMPLATES) {
  list.push({ id: `basis-${def.id}`, name: def.name, cat: 'basis', shape: def.id, text: def.defaultText, layout: T, frame: def.defaults.frame.style, inset: def.defaults.frame.inset });
}

export const PRESETS: readonly Preset[] = list;

export const getPreset = (id: string): Preset | undefined => PRESETS.find((p) => p.id === id);

/** Baut aus einer Vorlage einen Entwurf. `sample` ersetzt den Haupttext. */
export function presetDesign(preset: Preset, sample?: string): Design {
  const def = getTemplate(preset.shape);
  const d = createDesign(preset.shape);
  d.name = preset.name;
  d.part = def.normalize({
    ...d.part,
    ...preset.part,
    hole: { ...d.part.hole, ...(preset.hole ? { mode: preset.hole } : {}) },
    frame: { style: preset.frame ?? 'none', inset: preset.inset ?? d.part.frame.inset },
  });
  const size = def.size(d.part);
  const ws = WORKSPACES.laser;
  d.pos = { x: Math.round((ws.width - size.w) / 2), y: Math.round((ws.height - size.h) / 2) };
  const fit = fitArea(def, d.part, frameDepth(d.part.frame.style, d.part.frame.inset, size));
  // Mitte des Textbereichs relativ zur Mitte des Teils
  const off = { x: fit.cx - size.w / 2, y: fit.cy - size.h / 2 };
  const { rx, ry } = fit;
  const r = Math.min(rx, ry);
  const round = fit.kind === 'ellipse';
  const font = preset.font ?? DEFAULT_FONT_ID;
  const op = preset.motifOp ?? 'engrave';
  // Vorlagen ohne Text (reine Motive) bleiben ohne Text.
  const typed = preset.text && sample && sample.trim() ? sample.trim() : preset.text;
  const main = preset.stacked && !typed.includes('\n') ? [...typed.replace(/\s+/g, '')].join('\n') : typed;

  const texts: TextBlock[] = [];
  const motifs: Motif[] = [];
  const n1 = (v: number) => Math.round(v * 10) / 10;
  const text = (t: string, o: { x?: number; y?: number; w?: number; h?: number; curve?: Curve } = {}) => {
    if (!t) return;
    texts.push(
      createTextBlock({
        text: t,
        fontId: font,
        x: n1(o.x ?? 0),
        y: n1(o.y ?? 0),
        curve: o.curve ?? 'none',
        box: o.w && o.h ? { w: n1(o.w), h: n1(o.h) } : null,
      }),
    );
  };
  /** Motiv in ein Feld (w × h) um (x, y) einpassen; Koordinaten relativ zur Mitte des Textbereichs. */
  const motif = (fig: string, x: number, y: number, w: number, h: number): number => {
    const u = figurePath(fig);
    if (!u) return 0;
    const s = Math.min(w / u.w, h / u.h);
    motifs.push(createMotif({ figure: fig, x: n1(x + off.x), y: n1(y + off.y), size: n1(s), op }));
    return s * u.w;
  };

  const lay = preset.layout;
  switch (lay.kind) {
    case 'text':
      text(main);
      break;
    case 'stack':
      if (round) {
        motif(lay.fig, 0, -0.34 * ry, 1.0 * rx, 0.78 * ry);
        text(main, { y: 0.44 * ry, w: 1.45 * rx, h: 0.4 * ry });
      } else if (ry > 2.5 * rx) {
        // Hochformat (Lesezeichen): Motiv oben, der Text füllt den Rest
        const m = 1.7 * rx;
        const top = -ry + m + 0.25 * rx;
        motif(lay.fig, 0, -ry + m / 2, m, m);
        text(main, { y: (top + ry) / 2, w: 1.9 * rx, h: ry - top });
      } else {
        motif(lay.fig, 0, -0.42 * ry, 1.7 * rx, 1.0 * ry);
        text(main, { y: 0.6 * ry, w: 1.9 * rx, h: 0.74 * ry });
      }
      break;
    case 'side':
    case 'pair': {
      if (round) {
        motif(lay.fig, 0, -0.34 * ry, 1.0 * rx, 0.78 * ry);
        text(main, { y: 0.44 * ry, w: 1.45 * rx, h: 0.4 * ry });
        break;
      }
      const pair = lay.kind === 'pair';
      const gap = Math.max(1.5, 0.07 * rx);
      const u = figurePath(lay.fig);
      const s = u ? Math.min(((pair ? 0.36 : 0.62) * rx) / u.w, (1.7 * ry) / u.h) : 0;
      const mw = u ? s * u.w : 0;
      motif(lay.fig, -rx + mw / 2, 0, mw, 1.7 * ry);
      if (pair) motif(lay.fig, rx - mw / 2, 0, mw, 1.7 * ry);
      const left = -rx + mw + gap;
      const right = pair ? rx - mw - gap : rx;
      text(main, { x: (left + right) / 2, w: right - left, h: 1.8 * ry });
      break;
    }
    case 'arc': {
      const below = lay.nameBelow && lay.bottom;
      text(below ? preset.text : main, { curve: 'top' });
      if (lay.fig) {
        const u = figurePath(lay.fig);
        const free = (lay.bottom ? 1.28 : 1.4) * r;
        const s = u ? free / Math.hypot(u.w, u.h) : 0;
        if (u) motif(lay.fig, 0, lay.bottom ? 0 : 0.1 * r, s * u.w, s * u.h);
      }
      if (lay.bottom) text(below ? (sample && sample.trim() ? sample.trim() : lay.bottom) : lay.bottom, { curve: 'bottom' });
      // Die Serie soll den Namen ersetzen, nicht den Spruch.
      if (below && texts[1]) d.series = { ...d.series, blockId: texts[1].id };
      break;
    }
    case 'ring':
      motif(lay.fig, 0, 0, 1.96 * r, 1.96 * r);
      text(main, { w: 0.9 * r, h: 0.55 * r });
      break;
    case 'motif':
      motif(lay.fig, 0, 0, 2 * rx * lay.k, 2 * ry * lay.k);
      text(main);
      break;
    case 'lines':
      if (rx > 1.2 * ry) {
        text(main, { y: 0.34 * ry, w: 1.9 * rx, h: 1.1 * ry });
        text(lay.small, { y: -0.64 * ry, w: 1.5 * rx, h: 0.4 * ry });
      } else {
        text(`${lay.small}\n${main}`);
      }
      break;
  }
  for (const e of preset.extra ?? []) {
    motifs.push(createMotif({ figure: e.fig, x: e.x, y: e.y, size: e.s, rotation: e.rot ?? 0, op: e.op ?? op }));
  }
  d.texts = texts;
  d.motifs = motifs;
  return d;
}
