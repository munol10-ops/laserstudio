import type { Compiled } from '../compile';
import { buildSvg, type Placed } from './svg';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Trägt die Auflösung als pHYs-Chunk in eine PNG-Datei ein. Browser schreiben
 * diese Angabe nicht; ohne sie kennt das Importprogramm die Größe in mm nicht.
 */
export function withDpi(png: Uint8Array, dpi: number): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || sig.some((b, i) => png[i] !== b)) throw new Error('Keine PNG-Datei');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const cv = new DataView(chunk.buffer);
  cv.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4); // "pHYs"
  cv.setUint32(8, ppm);
  cv.setUint32(12, ppm);
  chunk[16] = 1; // Einheit: Meter
  cv.setUint32(17, crc32(chunk.subarray(4, 17)));

  const parts: Uint8Array[] = [png.subarray(0, 8)];
  let off = 8;
  while (off + 12 <= png.length) {
    const len = view.getUint32(off);
    const type = String.fromCharCode(png[off + 4]!, png[off + 5]!, png[off + 6]!, png[off + 7]!);
    const end = off + 12 + len;
    if (type !== 'pHYs') parts.push(png.subarray(off, end)); // vorhandene Angabe ersetzen
    if (type === 'IHDR') parts.push(chunk);
    off = end;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

export interface PngResult {
  blob: Blob;
  widthPx: number;
  heightPx: number;
  /** Tatsächliche Auflösung; kleiner als gewünscht, wenn das Bild sonst zu groß würde. */
  dpi: number;
}

/** Größte Bildfläche, die mobile Browser (iOS Safari) noch sicher rastern. */
const MAX_PIXELS = 16_000_000;

/**
 * Rastert das Design als Schwarz-Weiß-Bild (weißer Grund, alle Linien und
 * Flächen schwarz) – gedacht als Fallback, falls der SVG-Import scheitert.
 */
export async function renderPng(input: Compiled | Placed[], wantedDpi = 300): Promise<PngResult> {
  const probe = buildSvg(input);
  if (probe.width <= 0 || probe.height <= 0) throw new Error('Das Design ist leer.');
  let dpi = wantedDpi;
  const px = (mm: number) => Math.max(1, Math.round((mm / 25.4) * dpi));
  if (px(probe.width) * px(probe.height) > MAX_PIXELS) {
    dpi = Math.floor(Math.sqrt(MAX_PIXELS / ((probe.width / 25.4) * (probe.height / 25.4))));
  }
  const widthPx = px(probe.width);
  const heightPx = px(probe.height);
  const { svg } = buildSvg(input, { mono: true, strokeWidth: 0.2, pixelSize: { width: widthPx, height: heightPx } });

  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Das Bild konnte nicht gerastert werden.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas wird vom Browser nicht unterstützt.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);
    const raw = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG-Erzeugung fehlgeschlagen.'))), 'image/png'),
    );
    const bytes = withDpi(new Uint8Array(await raw.arrayBuffer()), dpi);
    return { blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' }), widthPx, heightPx, dpi };
  } finally {
    URL.revokeObjectURL(url);
  }
}
