/**
 * Motiv-Bibliothek: berechnete Figuren aus Grundformen und Booleschen Operationen.
 * Gezeichnet wird in einem 100×100-Raster (y nach unten); `figurePath` liefert jede Figur
 * normiert: Mitte der Ausdehnung im Ursprung, größere Kantenlänge = 1.
 * `SILHOUETTES` sind vollflächige Umrisse mit genau einer Außenkontur für Schnittformen.
 */
import { intersect, subtract, unite, uniteSelf } from '../geo/boolean';
import { bbox, flatten, isClosed, parseD, subpaths, transformPath, type Path } from '../geo/path';
import { circle, ellipse, roundedPolygon, roundedRect } from '../geo/shapes';

export type FigureGroup = 'weihnachten' | 'natur' | 'feier' | 'liebe' | 'kind' | 'zuhause' | 'tiere' | 'zeichen';

export const FIGURE_GROUP_LABEL: Record<FigureGroup, string> = {
  weihnachten: 'Weihnachten & Winter',
  natur: 'Natur & Garten',
  feier: 'Feiern & Genuss',
  liebe: 'Liebe & Glaube',
  kind: 'Baby & Kind',
  zuhause: 'Zuhause & Hobby',
  tiere: 'Tiere',
  zeichen: 'Zeichen',
};

// ---------------------------------------------------------------------------
// Werkzeuge
// ---------------------------------------------------------------------------

/** Kehrt die Umlaufrichtung jeder Teilkontur um. */
function reversed(path: Path): Path {
  const out: Path = [];
  for (const sub of subpaths(path)) {
    const segs = sub.filter((c) => c.t !== 'Z') as Exclude<Path[number], { t: 'Z' }>[];
    const n = segs.length;
    if (n === 0) continue;
    out.push({ t: 'M', x: segs[n - 1]!.x, y: segs[n - 1]!.y });
    for (let i = n - 1; i >= 1; i--) {
      const c = segs[i]!;
      const to = segs[i - 1]!;
      out.push(c.t === 'C' ? { t: 'C', x1: c.x2, y1: c.y2, x2: c.x1, y2: c.y1, x: to.x, y: to.y } : { t: 'L', x: to.x, y: to.y });
    }
    if (isClosed(sub)) out.push({ t: 'Z' });
  }
  return out;
}

/** Fläche mit Vorzeichen; positiv = im Uhrzeigersinn (y nach unten). */
function signedArea(path: Path): number {
  const pts = flatten(path, 0.2);
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/**
 * Kontur aus SVG-Pfaddaten, immer im Uhrzeigersinn. Einheitliche Umlaufrichtung ist nötig,
 * damit sich überlappende Teile unter der Nonzero-Regel addieren statt auszulöschen.
 */
const D = (d: string): Path => {
  const p = parseD(d);
  return signedArea(p) < 0 ? reversed(p) : p;
};
/** Flächeninhalt nach der Nonzero-Regel genügt hier als Betrag der Summe (alle Teile laufen gleich herum). */
const areaOf = (p: Path): number => Math.abs(subpaths(p).reduce((sum, s) => sum + signedArea(s), 0));

/**
 * Vereinigung zweier Flächen. paper.js liefert bei Kanten, die genau aufeinanderliegen, vereinzelt
 * ein leeres oder zu kleines Ergebnis; dann wird mit minimal verschobenem zweitem Teil wiederholt.
 */
function unite2(a: Path, b: Path): Path {
  const need = Math.max(areaOf(a), areaOf(b)) * 0.999;
  for (const [dx, dy] of [[0, 0], [0.013, 0.007], [-0.011, 0.017]] as const) {
    const res = unite(a, dx || dy ? move(b, dx, dy) : b);
    if (areaOf(res) >= need) return res;
  }
  return [...a, ...b];
}
const U = (...p: Path[]): Path => p.reduce((a, b) => unite2(a, b));
const minus = (a: Path, ...b: Path[]): Path => b.reduce((acc, x) => subtract(acc, x), a);
const all = (...p: Path[]): Path => p.flat();
const rr = roundedRect;

/** Polygon mit gerundeten Ecken; die Umlaufrichtung wird bei Bedarf gedreht. */
function poly(pts: [number, number, number?][], r = 0): Path {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ordered = area < 0 ? [...pts].reverse() : pts;
  return roundedPolygon(ordered.map(([x, y, cr]) => ({ x, y, r: cr ?? r })));
}

function rot(p: Path, deg: number, cx = 50, cy = 50): Path {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return transformPath(p, { a: c, b: s, c: -s, d: c, e: cx - c * cx + s * cy, f: cy - s * cx - c * cy });
}

const mirror = (p: Path, cx = 50): Path => reversed(transformPath(p, { a: -1, b: 0, c: 0, d: 1, e: 2 * cx, f: 0 }));
const move = (p: Path, dx: number, dy: number, s = 1): Path => transformPath(p, { a: s, b: 0, c: 0, d: s, e: dx, f: dy });
/** Figur und ihr Spiegelbild an der senkrechten Mittelachse. */
const both = (p: Path): Path => all(p, mirror(p));
const ring = (cx: number, cy: number, ro: number, ri: number): Path => subtract(circle(cx, cy, ro), circle(cx, cy, ri));

function star(cx: number, cy: number, n: number, R: number, r: number, round = 0, deg0 = -90): Path {
  const pts: [number, number, number?][] = [];
  for (let i = 0; i < 2 * n; i++) {
    const a = ((deg0 + (i * 180) / n) * Math.PI) / 180;
    const rad = i % 2 === 0 ? R : r;
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a), i % 2 === 0 ? round : round * 0.6]);
  }
  return poly(pts);
}

/** Spitzovales Blatt von (0,0) nach (len,0), auf Wunsch verschoben und gedreht. */
function leaf(x: number, y: number, len: number, wid: number, deg: number): Path {
  const p = D(`M0 0 C${len * 0.3} ${-wid} ${len * 0.75} ${-wid * 0.8} ${len} 0 C${len * 0.75} ${wid * 0.8} ${len * 0.3} ${wid} 0 0 Z`);
  return rot(move(p, x, y), deg, x, y);
}

const HEART = 'M50 94 C22 68 3 48 3 28 C3 12 15 3 28 3 C38 3 46 9 50 19 C54 9 62 3 72 3 C85 3 97 12 97 28 C97 48 78 68 50 94 Z';
const DROP = 'M50 2 C62 28 86 46 86 66 C86 86 70 98 50 98 C30 98 14 86 14 66 C14 46 38 28 50 2 Z';

// ---------------------------------------------------------------------------
// Figuren
// ---------------------------------------------------------------------------

function snowflake(kind: 1 | 2 | 3): Path {
  if (kind === 1) {
    const twig = (y: number, len: number) => both(rot(rr(47, y - len, 6, len, 3), 50, 50, y));
    const arm = all(rr(46, 3, 8, 47, 4), twig(19, 13), twig(31, 10));
    return uniteSelf(all(...[0, 60, 120, 180, 240, 300].map((a) => rot(arm, a)), star(50, 50, 6, 15, 12, 1, 0)));
  }
  if (kind === 2) {
    const tip = poly([[50, 2], [58, 14], [50, 26], [42, 14]], 1.5);
    const arm = all(rr(47, 8, 6, 42, 3), tip, both(rot(rr(47.5, 18, 5, 12, 2.5), 55, 50, 30)));
    return minus(uniteSelf(all(...[0, 60, 120, 180, 240, 300].map((a) => rot(arm, a)), star(50, 50, 6, 15, 11.5, 1, 0))), circle(50, 50, 4.5));
  }
  const arm = all(rr(48, 4, 4, 46, 2), both(rot(rr(48.3, 10, 3.4, 12, 1.7), 45, 50, 22)), both(rot(rr(48.3, 24, 3.4, 9, 1.7), 45, 50, 33)));
  const short = rr(48.5, 26, 3, 24, 1.5);
  return uniteSelf(all(...[0, 60, 120, 180, 240, 300].flatMap((a) => [rot(arm, a), rot(short, a + 30)]), circle(50, 50, 6)));
}

const tree = (): Path =>
  poly(
    [[50, 0], [70, 30], [61, 30], [81, 59], [70, 59], [91, 88], [57, 88], [57, 100], [43, 100], [43, 88], [9, 88], [30, 59], [19, 59], [39, 30], [30, 30]],
    2.2,
  );

const treeSimple = (): Path => U(poly([[50, 2], [88, 86], [12, 86]], 5), rr(43, 82, 14, 16, 2));

const bell = (): Path =>
  U(D('M50 8 C68 8 74 24 76 44 C78 62 84 72 93 80 L93 87 L7 87 L7 80 C16 72 22 62 24 44 C26 24 32 8 50 8 Z'), circle(50, 90, 8), circle(50, 7, 6));

const bauble = (): Path => U(circle(50, 58, 40), rr(40, 6, 20, 16, 3));

function gift(): Path {
  const box = minus(U(rr(12, 40, 76, 56, 3), rr(6, 28, 88, 16, 3)), rr(45, 26, 10, 72, 0));
  const loop = minus(rot(ellipse(33, 17, 15, 9), -22, 33, 17), rot(ellipse(33, 17, 8.5, 4), -22, 33, 17));
  return all(box, U(loop, mirror(loop), circle(50, 24, 5.5)));
}

const giftSolid = (): Path => U(rr(12, 40, 76, 56, 3), rr(6, 28, 88, 16, 3), rot(ellipse(34, 18, 15, 9), -22, 34, 18), rot(ellipse(66, 18, 15, 9), 22, 66, 18), circle(50, 20, 9), rr(24, 21, 52, 9, 0));

const candle = (): Path =>
  all(U(rr(38, 42, 24, 52, 3), rr(24, 90, 52, 8, 4)), D('M50 6 C60 18 62 27 50 36 C38 27 40 18 50 6 Z'));

function candyCane(): Path {
  const hook = minus(ring(40, 34, 26, 12), rr(-10, 34, 120, 80, 0));
  let cane = U(hook, rr(52, 30, 14, 68, 7), circle(21, 34, 7));
  for (const y of [8, 26, 44, 62, 80]) cane = subtract(cane, rot(rr(-20, y, 140, 5, 0), -35, 50, y + 2.5));
  return cane;
}

function snowman(detail: boolean): Path {
  const body = U(circle(50, 73, 26), circle(50, 37, 18), rr(38, 4, 24, 18, 2), rr(29, 18, 42, 6, 3));
  if (!detail) return body;
  return minus(body, circle(44, 34, 2.4), circle(56, 34, 2.4), circle(50, 62, 2.8), circle(50, 74, 2.8), circle(50, 86, 2.8), rr(38, 13, 24, 2.5, 0));
}

function gingerbread(detail: boolean): Path {
  const leg = rot(rr(31, 60, 18, 40, 9), 14, 40, 62);
  const body = U(circle(50, 20, 17), rr(33, 32, 34, 42, 12), rr(5, 37, 90, 17, 8.5), leg, mirror(leg));
  if (!detail) return body;
  return minus(body, circle(44, 17, 2.4), circle(56, 17, 2.4), circle(50, 45, 2.8), circle(50, 56, 2.8), D('M42 24 Q50 31 58 24 Q50 28 42 24 Z'));
}

const stocking = (detail: boolean): Path => {
  const s = U(rr(30, 12, 30, 60, 4), rr(30, 62, 60, 34, 17), rr(24, 4, 42, 18, 5));
  return detail ? minus(s, rr(20, 21.5, 50, 2.5, 0)) : s;
};

function holly(): Path {
  const blade = (len: number, wid: number): Path => {
    const xs = [0, 0.2, 0.42, 0.64, 0.84, 1];
    const w = [0, 0.85, 1, 0.9, 0.6, 0];
    let d = 'M0 0';
    for (let i = 1; i < xs.length; i++) d += ` Q${((xs[i - 1]! + xs[i]!) / 2) * len} ${-wid * Math.min(w[i - 1]!, w[i]!) * 0.35} ${xs[i]! * len} ${-wid * w[i]!}`;
    for (let i = xs.length - 2; i >= 0; i--) d += ` Q${((xs[i + 1]! + xs[i]!) / 2) * len} ${wid * Math.min(w[i + 1]!, w[i]!) * 0.35} ${xs[i]! * len} ${wid * w[i]!}`;
    return D(d + ' Z');
  };
  const l = rot(move(blade(54, 14), 47, 60), -128, 47, 60);
  const r = rot(move(blade(54, 14), 53, 60), -52, 53, 60);
  return all(l, r, circle(42, 70, 7), circle(58, 70, 7), circle(50, 82, 7));
}

const angel = (): Path => {
  const wing = rot(ellipse(26, 44, 22, 12), -28, 26, 44);
  return all(U(circle(50, 18, 11), poly([[50, 26, 4], [80, 96, 3], [20, 96, 3]]), wing, mirror(wing)), subtract(ellipse(50, 3.5, 11, 3.5), ellipse(50, 3.5, 7, 1.4)));
};

const moon = (): Path => subtract(circle(50, 50, 46), circle(70, 40, 40));

function house(detail: boolean): Path {
  const h = U(poly([[50, 4], [96, 44], [84, 44], [84, 96], [16, 96], [16, 44], [4, 44]], 3), rr(66, 10, 12, 26, 1.5));
  return detail ? minus(h, rr(42, 64, 16, 32, 2), rr(24, 52, 12, 12, 1.5), rr(64, 52, 12, 12, 1.5)) : h;
}

const flower = (detail: boolean): Path => {
  const f = uniteSelf(all(...[0, 45, 90, 135, 180, 225, 270, 315].map((a) => rot(ellipse(50, 24, 13, 24), a)), circle(50, 50, 14)));
  return detail ? subtract(f, circle(50, 50, 9)) : f;
};

const leafBig = (detail: boolean): Path => {
  const l = D('M50 2 C86 28 86 68 50 98 C14 68 14 28 50 2 Z');
  return detail ? subtract(l, rr(48.6, 16, 2.8, 70, 1.4)) : l;
};

function branch(): Path {
  const parts: Path[] = [rr(48.6, 6, 2.8, 92, 1.4), leaf(50, 8, 14, 5, -90)];
  [22, 37, 52, 67, 82].forEach((y, i) => {
    parts.push(leaf(50, y, 21, 7, i % 2 === 0 ? -35 : -145));
    parts.push(leaf(50, y + 7, 21, 7, i % 2 === 0 ? -145 : -35));
  });
  return uniteSelf(all(...parts));
}

function wreath(): Path {
  const parts: Path[] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i * 20 * Math.PI) / 180;
    const x = 50 + 39 * Math.cos(a);
    const y = 50 + 39 * Math.sin(a);
    parts.push(leaf(x, y, 16, 5.5, i * 20 + 90 + (i % 2 === 0 ? 28 : -28)));
  }
  return uniteSelf(all(ring(50, 50, 40.2, 37.8), ...parts));
}

const crown = (detail: boolean): Path => {
  const c = U(poly([[8, 88], [4, 30], [28, 54], [50, 16], [72, 54], [96, 30], [92, 88]], 2), circle(7, 31, 5.5), circle(50, 17, 6), circle(93, 31, 5.5));
  return detail ? subtract(c, rr(0, 71, 100, 3.5, 0)) : c;
};

const paw = (): Path =>
  all(
    D('M50 50 C64 50 76 62 76 74 C76 86 66 90 58 86 C54 84 46 84 42 86 C34 90 24 86 24 74 C24 62 36 50 50 50 Z'),
    rot(ellipse(20, 42, 9, 12), -22, 20, 42),
    rot(ellipse(39, 24, 9, 13), -7, 39, 24),
    rot(ellipse(61, 24, 9, 13), 7, 61, 24),
    rot(ellipse(80, 42, 9, 12), 22, 80, 42),
  );

function anchor(): Path {
  const arc = minus(ring(50, 52, 42, 34), rr(-10, -10, 120, 76, 0));
  const fluke = poly([[4, 60], [22, 66], [10, 80]], 1.5);
  return U(ring(50, 13, 11, 5.5), rr(46, 22, 8, 70, 2), rr(30, 32, 40, 7, 3.5), arc, fluke, mirror(fluke));
}

const sun = (): Path => all(circle(50, 50, 22), ...[...Array(12).keys()].map((i) => rot(rr(47.4, 3, 5.2, 17, 2.6), i * 30)));

const cloud = (): Path => U(circle(28, 62, 20), circle(50, 46, 27), circle(74, 60, 21), rr(22, 60, 58, 22, 11));

const bolt = (): Path => poly([[60, 2], [18, 56], [44, 56], [34, 98], [84, 40], [56, 40], [72, 2]], 1.5);

const mountain = (): Path =>
  all(minus(poly([[2, 92], [34, 24], [50, 54], [66, 34], [98, 92]], 2), D('M26 41 L34 24 L42 39 L37 46 L33 41 L29 46 Z')), circle(82, 18, 9));

const compass = (): Path => U(star(50, 50, 4, 48, 11, 0.5), star(50, 50, 4, 30, 9, 0.5, -45), ring(50, 50, 33, 30));

const note = (): Path =>
  U(rot(ellipse(26, 82, 13, 9.5), -20, 26, 82), rot(ellipse(74, 72, 13, 9.5), -20, 74, 72), rr(34, 20, 5, 62, 1), rr(82, 10, 5, 62, 1), poly([[34, 20], [87, 10], [87, 25], [34, 35]], 1));

const rings = (): Path => U(ring(35, 56, 30, 23), ring(65, 56, 30, 23));

function feet(): Path {
  const foot = all(rot(ellipse(30, 64, 14, 27), 8, 30, 64), circle(15, 28, 6), circle(27, 23, 5), circle(37, 25, 4.3), circle(45, 30, 3.7), circle(51, 37, 3.2));
  return all(move(foot, -8, 0), mirror(move(foot, -8, 0)));
}

function butterfly(detail: boolean): Path {
  const up = rot(ellipse(27, 36, 24, 29), -22, 27, 36);
  const low = rot(ellipse(31, 72, 18, 21), 24, 31, 72);
  const b = U(up, low, mirror(up), mirror(low), rr(46.5, 20, 7, 62, 3.5), ellipse(50, 52, 9, 22));
  return detail ? minus(b, circle(27, 34, 8), circle(73, 34, 8), circle(31, 72, 5.5), circle(69, 72, 5.5)) : b;
}

function clover(): Path {
  const h = transformPath(D(HEART), { a: 0.47, b: 0, c: 0, d: 0.47, e: 50 - 0.47 * 50, f: 50 - 0.47 * 94 });
  return U(...[0, 90, 180, 270].map((a) => rot(h, a)), circle(50, 50, 6));
}

function horseshoe(): Path {
  let h = minus(ellipse(50, 48, 43, 46), ellipse(50, 50, 24, 30), rr(26, 70, 48, 40, 0));
  for (const a of [170, 205, 240, 300, 335, 370]) {
    const t = (a * Math.PI) / 180;
    h = subtract(h, circle(50 + 33.5 * Math.cos(t), 48 + 38 * Math.sin(t), 2.6));
  }
  return h;
}

const fish = (): Path => minus(U(D('M6 50 C26 20 62 20 80 50 C62 80 26 80 6 50 Z'), poly([[70, 50], [96, 28], [96, 72]], 2)), circle(25, 46, 3.5));

const cross = (): Path => U(rr(42, 4, 16, 92, 2), rr(18, 28, 64, 16, 2));

const cup = (): Path =>
  all(
    U(poly([[16, 32, 2], [74, 32, 2], [68, 84, 10], [22, 84, 10]]), ring(77, 52, 16, 9)),
    rr(6, 89, 78, 7, 3.5),
    rot(rr(33, 6, 5, 19, 2.5), 14, 35, 15),
    rot(rr(50, 6, 5, 19, 2.5), -14, 52, 15),
  );

const wineGlass = (): Path => U(D('M27 5 L73 5 C75 34 65 51 50 53 C35 51 25 34 27 5 Z'), rr(48, 50, 4, 38, 0), ellipse(50, 92, 22, 5));

const beer = (): Path =>
  minus(U(rr(20, 26, 46, 70, 5), minus(rr(58, 38, 28, 40, 13), rr(64, 46, 14, 24, 7)), circle(26, 24, 10), circle(40, 19, 12), circle(55, 21, 11), circle(64, 27, 8)), rr(30, 46, 5, 38, 2.5), rr(41, 46, 5, 38, 2.5), rr(52, 46, 5, 38, 2.5));

const cupcake = (): Path =>
  all(
    minus(poly([[24, 58, 1], [76, 58, 1], [68, 96, 4], [32, 96, 4]]), rr(36, 62, 3, 30, 1.5), rr(48.5, 62, 3, 30, 1.5), rr(61, 62, 3, 30, 1.5)),
    minus(U(circle(33, 46, 13), circle(50, 38, 18), circle(67, 46, 13), circle(50, 22, 10)), rr(0, 54, 100, 50, 0)),
    circle(50, 7, 5.5),
  );

const balloon = (): Path => U(ellipse(50, 38, 30, 36), poly([[50, 72], [56, 82], [44, 82]], 1.5), D('M49 80 C44 86 56 90 50 99 L52 99 C58 90 46 86 51 80 Z'));

const egg = (detail: boolean): Path => {
  const e = D('M50 4 C74 4 88 44 88 62 C88 84 72 98 50 98 C28 98 12 84 12 62 C12 44 26 4 50 4 Z');
  if (!detail) return e;
  let zig = 'M0 40';
  for (let x = 0; x <= 100; x += 10) zig += ` L${x} ${x % 20 === 0 ? 40 : 33}`;
  for (let x = 100; x >= 0; x -= 10) zig += ` L${x} ${x % 20 === 0 ? 45 : 38}`;
  return minus(e, D(zig + ' Z'), rr(0, 64, 100, 4.5, 0), circle(50, 80, 4), circle(36, 78, 3), circle(64, 78, 3));
};

const bunny = (detail: boolean): Path => {
  const ear = rot(ellipse(34, 26, 10, 26), -10, 34, 50);
  const b = U(circle(50, 68, 28), ear, mirror(ear));
  return detail ? minus(b, circle(40, 62, 3), circle(60, 62, 3), poly([[46, 72], [54, 72], [50, 77]], 1), rot(ellipse(34, 24, 4, 16), -10, 34, 50), mirror(rot(ellipse(34, 24, 4, 16), -10, 34, 50))) : b;
};

const pumpkin = (detail: boolean): Path => {
  const p = U(ellipse(28, 60, 24, 32), ellipse(50, 60, 24, 35), ellipse(72, 60, 24, 32), rot(rr(46, 12, 9, 18, 3), 12, 50, 26));
  return detail ? minus(p, poly([[30, 52], [42, 52], [36, 42]], 1), poly([[58, 52], [70, 52], [64, 42]], 1), D('M28 66 Q50 90 72 66 L64 68 L60 74 L54 70 L50 76 L46 70 L40 74 L36 68 Z')) : p;
};

const ghost = (detail: boolean): Path => {
  const g = D('M14 96 L14 44 C14 18 30 4 50 4 C70 4 86 18 86 44 L86 96 Q77 82 68 96 Q59 82 50 96 Q41 82 32 96 Q23 82 14 96 Z');
  return detail ? minus(g, ellipse(38, 38, 5, 8), ellipse(62, 38, 5, 8), ellipse(50, 58, 5, 7)) : g;
};

const bat = (): Path => {
  const wing = D('M46 42 L6 26 Q16 44 10 62 Q20 52 28 64 Q37 55 46 64 Z');
  const ear = poly([[42, 28], [44, 16], [50, 26]], 1);
  return U(wing, mirror(wing), ellipse(50, 54, 10, 17), circle(50, 34, 9), ear, mirror(ear));
};

const key = (): Path => U(ring(24, 50, 20, 9), rr(40, 46, 56, 8, 2), rr(72, 52, 8, 15, 1.5), rr(85, 52, 8, 11, 1.5));

const gem = (): Path => minus(poly([[24, 10], [76, 10], [98, 38], [50, 94], [2, 38]], 2), rr(0, 36.5, 100, 3, 0), poly([[35, 38], [38, 38], [50, 88]], 0), poly([[62, 38], [65, 38], [50, 88]], 0));

const tent = (): Path => all(minus(poly([[50, 12], [94, 90], [6, 90]], 3), poly([[50, 46], [64, 92], [36, 92]], 0)), rr(2, 92, 96, 4, 2));

const bone = (): Path => U(rr(20, 37, 60, 26, 4), circle(18, 34, 14), circle(18, 66, 14), circle(82, 34, 14), circle(82, 66, 14));

function plant(): Path {
  return all(
    U(poly([[30, 64, 1], [70, 64, 1], [64, 97, 4], [36, 97, 4]]), rr(25, 55, 50, 11, 3)),
    uniteSelf(all(rr(48.6, 22, 2.8, 34, 1.4), leaf(50, 30, 26, 10, -90), leaf(50, 50, 28, 9, -28), leaf(50, 50, 28, 9, -152))),
  );
}

const bottle = (): Path =>
  U(rr(34, 36, 32, 60, 9), rr(31, 27, 38, 11, 3), rr(42, 20, 16, 9, 2), ellipse(50, 13, 8, 11));

const moonStar = (): Path => all(subtract(circle(44, 54, 42), circle(62, 44, 36)), star(72, 34, 5, 15, 6.2, 1));

function rocket(): Path {
  const fin = poly([[31, 52], [13, 84], [31, 74]], 2);
  return all(minus(U(D('M50 2 C67 18 70 42 70 72 L30 72 C30 42 33 18 50 2 Z'), fin, mirror(fin)), circle(50, 36, 8)), D('M50 99 C42 90 40 84 44 76 L56 76 C60 84 58 90 50 99 Z'));
}

const sailboat = (): Path => all(poly([[8, 70, 1], [92, 70, 1], [76, 91, 6], [24, 91, 6]]), rr(48, 6, 3.4, 62, 1), poly([[54, 8], [90, 63], [54, 63]], 2), poly([[45, 20], [45, 63], [14, 63]], 2));

function cactus(): Path {
  const left = U(rr(14, 38, 14, 30, 7), rr(14, 54, 32, 14, 7));
  const right = U(rr(72, 24, 14, 32, 7), rr(54, 42, 32, 14, 7));
  return U(rr(40, 8, 20, 90, 10), left, right);
}

const tulip = (): Path =>
  uniteSelf(all(D('M30 8 Q40 26 50 8 Q60 26 70 8 L72 38 C72 54 60 60 50 60 C40 60 28 54 28 38 Z'), rr(48.4, 58, 3.2, 40, 1.6), leaf(50, 92, 30, 9, -55), leaf(50, 92, 30, 9, -125)));

const cake = (): Path =>
  all(rr(8, 91, 84, 6, 3), rr(18, 58, 64, 31, 4), rr(28, 33, 44, 23, 4), rr(48, 15, 4, 17, 1), D('M50 2 C55 8 55 11 50 14 C45 11 45 8 50 2 Z'));

const catHead = (detail: boolean): Path => {
  const ear = poly([[15, 50], [18, 8], [46, 30]], 3);
  const c = U(ellipse(50, 60, 37, 32), ear, mirror(ear));
  return detail ? minus(c, rot(ellipse(36, 56, 5, 7), 15, 36, 56), rot(ellipse(64, 56, 5, 7), -15, 64, 56), poly([[46, 68], [54, 68], [50, 73]], 1)) : c;
};

const hammer = (): Path => rot(U(rr(45.5, 30, 9, 68, 3), rr(22, 8, 56, 24, 4)), 35);

function gear(): Path {
  return minus(uniteSelf(all(circle(50, 50, 35), ...[...Array(8).keys()].map((i) => rot(rr(42.5, 3, 15, 20, 2.5), i * 45)))), circle(50, 50, 14));
}

function wifi(): Path {
  const arcs = all(ring(50, 86, 78, 66), ring(50, 86, 54, 42), ring(50, 86, 30, 18));
  const wedge = poly([[50, 86], [-40, -4], [140, -4]], 0);
  return all(intersect(arcs, wedge), circle(50, 86, 8));
}

const arrow = (): Path => poly([[4, 38], [58, 38], [58, 18], [96, 50], [58, 82], [58, 62], [4, 62]], 2.5);

const pin = (): Path => subtract(D('M50 98 C30 66 16 52 16 36 C16 16 32 4 50 4 C68 4 84 16 84 36 C84 52 70 66 50 98 Z'), circle(50, 36, 13));

const book = (): Path => {
  const page = minus(poly([[4, 22], [46, 30], [46, 90], [4, 82]], 2), rr(12, 40, 26, 2.6, 0), rr(12, 50, 26, 2.6, 0), rr(12, 60, 26, 2.6, 0));
  return both(page);
};

const gradCap = (): Path =>
  all(poly([[50, 14], [98, 36], [50, 58], [2, 36]], 2), D('M24 53 L50 65 L76 53 L76 74 Q50 92 24 74 Z'), rr(88, 38, 3, 28, 1.5), circle(89.5, 70, 4.5));

const deciduous = (): Path => U(circle(50, 32, 26), circle(29, 46, 21), circle(71, 46, 21), circle(50, 54, 22), poly([[44, 66], [56, 66], [61, 98], [39, 98]], 2));

function apple(): Path {
  return all(
    minus(U(ellipse(37, 60, 27, 33), ellipse(63, 60, 27, 33)), ellipse(50, 22, 12, 6)),
    rot(rr(48, 8, 4, 20, 2), 12, 50, 28),
    leaf(54, 18, 24, 8, -28),
  );
}

const wineBottle = (): Path => U(rr(34, 40, 32, 58, 5), poly([[34, 48], [44, 24], [56, 24], [66, 48]], 2), rr(44, 3, 12, 26, 2));

const sparkle = (): Path => D('M50 0 Q56 44 100 50 Q56 56 50 100 Q44 56 0 50 Q44 44 50 0 Z');

const shield = (): Path => D('M8 6 L92 6 L92 46 C92 72 74 88 50 98 C26 88 8 72 8 46 Z');

const speech = (): Path => U(rr(4, 8, 92, 66, 14), poly([[24, 66], [44, 66], [22, 94]], 2));

// ---------------------------------------------------------------------------
// Verzeichnis
// ---------------------------------------------------------------------------

export interface FigureDef {
  id: string;
  name: string;
  group: FigureGroup;
  build(): Path;
}

const F = (id: string, name: string, group: FigureGroup, build: () => Path): FigureDef => ({ id, name, group, build });

export const FIGURES: FigureDef[] = [
  F('star', 'Stern', 'weihnachten', () => star(50, 50, 5, 50, 21, 2.2)),
  F('sparkle', 'Funkelstern', 'weihnachten', sparkle),
  F('snowflake1', 'Schneeflocke kräftig', 'weihnachten', () => snowflake(1)),
  F('snowflake2', 'Schneeflocke Kristall', 'weihnachten', () => snowflake(2)),
  F('snowflake3', 'Schneeflocke fein', 'weihnachten', () => snowflake(3)),
  F('tree', 'Tanne', 'weihnachten', tree),
  F('treeSimple', 'Tanne schlicht', 'weihnachten', treeSimple),
  F('bell', 'Glocke', 'weihnachten', bell),
  F('bauble', 'Christbaumkugel', 'weihnachten', bauble),
  F('gift', 'Geschenk', 'weihnachten', gift),
  F('candle', 'Kerze', 'weihnachten', candle),
  F('candyCane', 'Zuckerstange', 'weihnachten', candyCane),
  F('snowman', 'Schneemann', 'weihnachten', () => snowman(true)),
  F('gingerbread', 'Lebkuchenmann', 'weihnachten', () => gingerbread(true)),
  F('stocking', 'Nikolausstiefel', 'weihnachten', () => stocking(true)),
  F('holly', 'Ilex', 'weihnachten', holly),
  F('angel', 'Engel', 'weihnachten', angel),
  F('wreath', 'Kranz', 'weihnachten', wreath),

  F('leaf', 'Blatt', 'natur', () => leafBig(true)),
  F('branch', 'Zweig', 'natur', branch),
  F('flower', 'Blume', 'natur', () => flower(true)),
  F('tulip', 'Tulpe', 'natur', tulip),
  F('plant', 'Topfpflanze', 'natur', plant),
  F('deciduous', 'Laubbaum', 'natur', deciduous),
  F('cactus', 'Kaktus', 'natur', cactus),
  F('sun', 'Sonne', 'natur', sun),
  F('moon', 'Mond', 'natur', moon),
  F('cloud', 'Wolke', 'natur', cloud),
  F('mountain', 'Berge', 'natur', mountain),
  F('apple', 'Apfel', 'natur', apple),
  F('clover', 'Kleeblatt', 'natur', clover),

  F('cake', 'Torte', 'feier', cake),
  F('cupcake', 'Cupcake', 'feier', cupcake),
  F('balloon', 'Luftballon', 'feier', balloon),
  F('cup', 'Tasse', 'feier', cup),
  F('wineGlass', 'Weinglas', 'feier', wineGlass),
  F('wineBottle', 'Weinflasche', 'feier', wineBottle),
  F('beer', 'Bierkrug', 'feier', beer),
  F('crown', 'Krone', 'feier', () => crown(true)),
  F('gem', 'Diamant', 'feier', gem),
  F('note', 'Musiknote', 'feier', note),
  F('gradCap', 'Doktorhut', 'feier', gradCap),

  F('heart', 'Herz', 'liebe', () => D(HEART)),
  F('rings', 'Ringe', 'liebe', rings),
  F('cross', 'Kreuz', 'liebe', cross),
  F('fish', 'Fisch', 'liebe', fish),
  F('anchor', 'Anker', 'liebe', anchor),
  F('horseshoe', 'Hufeisen', 'liebe', horseshoe),

  F('feet', 'Babyfüße', 'kind', feet),
  F('bottle', 'Fläschchen', 'kind', bottle),
  F('moonStar', 'Mond mit Stern', 'kind', moonStar),
  F('rocket', 'Rakete', 'kind', rocket),
  F('sailboat', 'Segelboot', 'kind', sailboat),
  F('egg', 'Osterei', 'kind', () => egg(true)),
  F('bunny', 'Hase', 'kind', () => bunny(true)),
  F('pumpkin', 'Kürbis', 'kind', () => pumpkin(true)),
  F('ghost', 'Gespenst', 'kind', () => ghost(true)),

  F('house', 'Haus', 'zuhause', () => house(true)),
  F('key', 'Schlüssel', 'zuhause', key),
  F('tent', 'Zelt', 'zuhause', tent),
  F('hammer', 'Hammer', 'zuhause', hammer),
  F('gear', 'Zahnrad', 'zuhause', gear),
  F('book', 'Buch', 'zuhause', book),
  F('wifi', 'WLAN', 'zuhause', wifi),
  F('compass', 'Kompass', 'zuhause', compass),

  F('paw', 'Pfote', 'tiere', paw),
  F('bone', 'Knochen', 'tiere', bone),
  F('catHead', 'Katze', 'tiere', () => catHead(true)),
  F('butterfly', 'Schmetterling', 'tiere', () => butterfly(true)),
  F('bat', 'Fledermaus', 'tiere', bat),

  F('bolt', 'Blitz', 'zeichen', bolt),
  F('arrow', 'Pfeil', 'zeichen', arrow),
  F('pin', 'Ortsmarke', 'zeichen', pin),
  F('drop', 'Tropfen', 'zeichen', () => D(DROP)),
  F('dot', 'Punkt', 'zeichen', () => circle(50, 50, 50)),
];

/** Vollflächige Umrisse für Schnittformen (ohne Augen, Fenster und andere Durchbrüche). */
export const SILHOUETTES: Record<string, () => Path> = {
  star: () => star(50, 50, 5, 50, 21, 2.2),
  heart: () => D(HEART),
  tree,
  treeSimple,
  bell,
  snowflake: () => snowflake(1),
  snowman: () => snowman(false),
  gingerbread: () => gingerbread(false),
  stocking: () => stocking(false),
  giftBox: giftSolid,
  house: () => house(false),
  cloud,
  moon,
  flower: () => flower(false),
  leaf: () => leafBig(false),
  crown: () => crown(false),
  bone,
  egg: () => egg(false),
  bunny: () => bunny(false),
  pumpkin: () => pumpkin(false),
  ghost: () => ghost(false),
  catHead: () => catHead(false),
  butterfly: () => butterfly(false),
  drop: () => D(DROP),
  shield,
  speech,
  balloon,
  cactus,
  deciduous,
  angel: () => U(circle(50, 18, 11), poly([[50, 26, 4], [80, 96, 3], [20, 96, 3]]), rr(42, 24, 16, 16, 4), rot(ellipse(26, 44, 22, 12), -28, 26, 44), mirror(rot(ellipse(26, 44, 22, 12), -28, 26, 44))),
};

export interface UnitFigure {
  path: Path;
  /** Ausdehnung der normierten Figur; die größere Kante ist 1. */
  w: number;
  h: number;
}

const cache = new Map<string, UnitFigure>();

function normalize(input: Path): UnitFigure {
  // Überlappende Teile zu sauberen Flächen vereinigen (Füllung unabhängig von der Füllregel).
  const raw = uniteSelf(input);
  const b = bbox(raw);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const s = 1 / Math.max(w, h, 1e-9);
  const path = transformPath(raw, { a: s, b: 0, c: 0, d: s, e: (-(b.minX + b.maxX) / 2) * s, f: (-(b.minY + b.maxY) / 2) * s });
  return { path, w: w * s, h: h * s };
}

function cached(key: string, build: (() => Path) | undefined): UnitFigure | null {
  let u = cache.get(key);
  if (!u) {
    if (!build) return null;
    u = normalize(build());
    cache.set(key, u);
  }
  return u;
}

export const getFigure = (id: string): FigureDef | undefined => FIGURES.find((f) => f.id === id);

/** Normierte Figur (Mitte im Ursprung, größere Kante = 1) oder null bei unbekannter Kennung. */
export const figurePath = (id: string): UnitFigure | null => cached(`f:${id}`, getFigure(id)?.build);

/** Normierter Umriss für Schnittformen. */
export const silhouettePath = (id: string): UnitFigure | null => cached(`s:${id}`, SILHOUETTES[id]);
