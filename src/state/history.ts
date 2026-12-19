/** Verlauf für Rückgängig/Wiederholen. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** Schlüssel der letzten Änderung; gleiche Schlüssel verschmelzen zu einem Schritt. */
  lastKey: string | null;
}

export const HISTORY_LIMIT = 100;

export function initHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], lastKey: null };
}

/**
 * Übernimmt einen neuen Zustand. Aufeinanderfolgende Änderungen mit gleichem
 * Schlüssel (ein Ziehvorgang, Tippen im selben Feld) bilden einen Undo-Schritt.
 */
export function commit<T>(h: History<T>, next: T, key: string | null = null): History<T> {
  if (next === h.present) return h;
  if (key !== null && key === h.lastKey && h.past.length > 0) {
    return { ...h, present: next, future: [] };
  }
  const past = [...h.past, h.present];
  if (past.length > HISTORY_LIMIT) past.shift();
  return { past, present: next, future: [], lastKey: key };
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h;
  const past = h.past.slice(0, -1);
  return { past, present: h.past[h.past.length - 1]!, future: [h.present, ...h.future], lastKey: null };
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1), lastKey: null };
}

/** Ersetzt den Verlauf komplett (neue Vorlage, geladener Entwurf). */
export function reset<T>(present: T): History<T> {
  return initHistory(present);
}

export type HistoryAction<T> =
  | { type: 'commit'; next: T; key?: string | null }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; present: T }
  /** Beendet das Verschmelzen: die nächste Änderung wird ein eigener Schritt. */
  | { type: 'seal' };

export function historyReducer<T>(h: History<T>, a: HistoryAction<T>): History<T> {
  switch (a.type) {
    case 'commit':
      return commit(h, a.next, a.key ?? null);
    case 'undo':
      return undo(h);
    case 'redo':
      return redo(h);
    case 'reset':
      return reset(a.present);
    case 'seal':
      return h.lastKey === null ? h : { ...h, lastKey: null };
  }
}
