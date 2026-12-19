/** Bild laden und auf das Raster der Lithophanie herunterrechnen (Browser, Canvas 2D). */

/** Längste Kante des Arbeitsbildes; mehr Pixel bringt der Druck nicht aufs Material. */
const MAX_SOURCE = 2400;

export interface SourceImage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** Pixelmaß der Originaldatei. */
  originalWidth: number;
  originalHeight: number;
  name: string;
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Der Browser stellt keine Zeichenfläche bereit.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close(): void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      // EXIF-Drehung (Hochkantfotos vom Handy) berücksichtigen.
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // Fallback unten
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Verkleinern in Halbierungsschritten: Ein einzelner großer Sprung würde je nach Browser Pixel
 * überspringen und im Relief Treppen und Moiré erzeugen.
 */
function downscale(source: CanvasImageSource, sw: number, sh: number, w: number, h: number): HTMLCanvasElement {
  let cur: CanvasImageSource = source;
  let cw = sw;
  let ch = sh;
  while (cw > 2 * w || ch > 2 * h) {
    const nw = Math.max(w, Math.ceil(cw / 2));
    const nh = Math.max(h, Math.ceil(ch / 2));
    const step = makeCanvas(nw, nh);
    step.ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    cur = step.canvas;
    cw = nw;
    ch = nh;
  }
  const out = makeCanvas(w, h);
  // Transparente Bereiche gelten als weiß (dünn).
  out.ctx.fillStyle = '#ffffff';
  out.ctx.fillRect(0, 0, w, h);
  out.ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, w, h);
  return out.canvas;
}

export async function loadSourceImage(file: File): Promise<SourceImage> {
  let d: Awaited<ReturnType<typeof decode>>;
  try {
    d = await decode(file);
  } catch {
    throw new Error('Die Datei lässt sich nicht als Bild lesen (JPG, PNG oder WebP verwenden).');
  }
  try {
    if (!(d.width > 0 && d.height > 0)) throw new Error('Das Bild hat keine Fläche.');
    const k = Math.min(1, MAX_SOURCE / Math.max(d.width, d.height));
    const w = Math.max(1, Math.round(d.width * k));
    const h = Math.max(1, Math.round(d.height * k));
    const canvas = downscale(d.source, d.width, d.height, w, h);
    return { canvas, width: w, height: h, originalWidth: d.width, originalHeight: d.height, name: file.name };
  } finally {
    d.close();
  }
}

/** Helligkeit (Rec. 709, 0..1) für `cols × rows` Stützpunkte, Zeile 0 oben. */
export function sampleGray(src: SourceImage, cols: number, rows: number): Float32Array {
  const canvas = downscale(src.canvas, src.width, src.height, cols, rows);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Der Browser stellt keine Zeichenfläche bereit.');
  const data = ctx.getImageData(0, 0, cols, rows).data;
  const out = new Float32Array(cols * rows);
  for (let i = 0, o = 0; o < out.length; i += 4, o++) {
    out[o] = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
  }
  return out;
}
