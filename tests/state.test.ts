import { describe, expect, it } from 'vitest';
import { withDpi } from '../src/export/png';
import { fileBase } from '../src/export/share';
import { createDesign } from '../src/model/defaults';
import { HISTORY_LIMIT, commit, historyReducer, initHistory, redo, undo } from '../src/state/history';
import { deleteDraft, loadCurrent, loadDrafts, sanitizeDesign, saveCurrent, saveDraft, type KeyValueStore } from '../src/state/storage';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe('Rückgängig/Wiederholen', () => {
  it('geht Schritte zurück und wieder vor', () => {
    let h = initHistory(0);
    h = commit(h, 1);
    h = commit(h, 2);
    expect(h.present).toBe(2);
    h = undo(h);
    expect(h.present).toBe(1);
    h = undo(h);
    expect(h.present).toBe(0);
    expect(undo(h)).toBe(h);
    h = redo(redo(h));
    expect(h.present).toBe(2);
    expect(redo(h)).toBe(h);
  });

  it('neue Änderung verwirft den Wiederholen-Zweig', () => {
    let h = commit(commit(initHistory('a'), 'b'), 'c');
    h = commit(undo(h), 'd');
    expect(h.future).toEqual([]);
    expect(h.past).toEqual(['a', 'b']);
  });

  it('gleicher Schlüssel verschmilzt zu einem Schritt (Ziehen, Tippen)', () => {
    let h = initHistory(0);
    for (let i = 1; i <= 20; i++) h = commit(h, i, 'drag:1');
    expect(h.past).toEqual([0]);
    h = commit(h, 99, 'drag:2');
    expect(h.past).toEqual([0, 20]);
    h = historyReducer(h, { type: 'seal' });
    h = commit(h, 100, 'drag:2');
    expect(h.past).toEqual([0, 20, 99]);
    expect(undo(h).present).toBe(99);
  });

  it('begrenzt die Länge des Verlaufs', () => {
    let h = initHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 50; i++) h = commit(h, i);
    expect(h.past.length).toBe(HISTORY_LIMIT);
  });
});

describe('Entwürfe in localStorage', () => {
  it('speichert, überschreibt, lädt und löscht Entwürfe', () => {
    const store = memoryStore();
    const a = createDesign('keychain', 'Anna');
    const b = createDesign('label', 'Marmelade');
    saveDraft(store, a, 1000);
    saveDraft(store, b, 2000);
    expect(loadDrafts(store).map((d) => d.id)).toEqual([b.id, a.id]);

    const a2 = { ...a, name: 'Anna neu' };
    const { drafts, ok } = saveDraft(store, a2, 3000);
    expect(ok).toBe(true);
    expect(drafts.length).toBe(2);
    expect(loadDrafts(store)[0]!.name).toBe('Anna neu');
    expect(loadDrafts(store)[0]!.design).toEqual(a2);

    expect(deleteDraft(store, b.id).map((d) => d.id)).toEqual([a.id]);
  });

  it('merkt sich den Arbeitsstand', () => {
    const store = memoryStore();
    expect(loadCurrent(store)).toBeNull();
    const d = createDesign('ornament');
    saveCurrent(store, d);
    expect(loadCurrent(store)).toEqual(d);
  });

  it('übersteht kaputte und unvollständige Daten', () => {
    const store = memoryStore();
    store.setItem('laserstudio.drafts.v1', '{kaputt');
    expect(loadDrafts(store)).toEqual([]);
    store.setItem('laserstudio.drafts.v1', JSON.stringify([{ design: { templateId: 'gibtsnicht' } }, 5, null]));
    expect(loadDrafts(store)).toEqual([]);

    expect(sanitizeDesign(null)).toBeNull();
    const partial = sanitizeDesign({ templateId: 'sign', part: { width: 'breit', height: 99999 }, texts: [{ text: 'Hi', op: 'fräsen' }] });
    expect(partial).not.toBeNull();
    expect(partial!.part.width).toBe(140); // Vorgabe statt Unsinn
    expect(partial!.part.height).toBe(320); // auf den gültigen Bereich begrenzt
    expect(partial!.texts[0]!.op).toBe('engrave');
    expect(partial!.texts[0]!.fontId).toBe('lato');
  });

  it('meldet einen vollen Speicher, statt abzustürzen', () => {
    const store = memoryStore();
    store.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(saveDraft(store, createDesign('sign')).ok).toBe(false);
    expect(saveCurrent(store, createDesign('sign'))).toBe(false);
  });
});

describe('PNG-Auflösung und Dateinamen', () => {
  // kleinstes gültiges PNG (1×1 Pixel)
  const png = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')
      .split('')
      .map((c) => c.charCodeAt(0)),
  );

  it('trägt 300 dpi als pHYs-Chunk direkt nach IHDR ein', () => {
    const out = withDpi(png, 300);
    expect(out.length).toBe(png.length + 21);
    const view = new DataView(out.buffer);
    const type = String.fromCharCode(...out.subarray(37, 41));
    expect(type).toBe('pHYs');
    expect(view.getUint32(41)).toBe(11811); // Pixel pro Meter
    expect(view.getUint32(45)).toBe(11811);
    expect(out[49]).toBe(1);
    // erneutes Setzen ersetzt den Chunk
    const again = withDpi(out, 150);
    expect(again.length).toBe(out.length);
    expect(new DataView(again.buffer).getUint32(41)).toBe(5906);
    expect(() => withDpi(new Uint8Array(40), 300)).toThrow();
  });

  it('bildet sichere Dateinamen', () => {
    expect(fileBase('Türschild Müller & Söhne')).toBe('Tuerschild-Mueller-Soehne');
    expect(fileBase('  ')).toBe('laserstudio');
    expect(fileBase('Größe/..\\x')).toBe('Groessex');
  });
});
