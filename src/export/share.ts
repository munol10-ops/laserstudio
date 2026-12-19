/** Dateiname aus dem Entwurfsnamen: Umlaute ausgeschrieben, nur sichere Zeichen. */
export function fileBase(name: string): string {
  const map: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue' };
  const s = name
    .replace(/[äöüßÄÖÜ]/g, (c) => map[c] ?? c)
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return s || 'laserstudio';
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Warum Teilen nicht geht – oder null, wenn die Web Share API Dateien annimmt. */
export function shareBlocker(): string | null {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return typeof window !== 'undefined' && !window.isSecureContext
      ? 'Teilen braucht eine sichere Verbindung (https oder localhost). Im Heimnetz über http bitte „Herunterladen“ nutzen.'
      : 'Dieser Browser unterstützt das Teilen von Dateien nicht.';
  }
  return null;
}

export type ShareOutcome = 'shared' | 'cancelled' | 'unsupported';

export async function shareFile(blob: Blob, filename: string, title: string): Promise<ShareOutcome> {
  if (shareBlocker()) return 'unsupported';
  const file = new File([blob], filename, { type: blob.type });
  const data: ShareData = { files: [file], title };
  if (typeof navigator.canShare === 'function' && !navigator.canShare(data)) return 'unsupported';
  try {
    await navigator.share(data);
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    throw err;
  }
}
