import { useCallback, useEffect, useMemo, useState } from 'react';
import { deleteStoredFont, listStoredFonts, putStoredFont } from '../state/fontStore';
import { BUNDLED_FONTS, fontDisplayName, parseFont, type FontLookup, type LoadedFont } from '../text/fonts';
import { clearLayoutCache } from '../text/layout';

export interface FontsState {
  /** Geladene Schriften in Anzeige-Reihenfolge (mitgelieferte zuerst). */
  list: LoadedFont[];
  lookup: FontLookup;
  loading: boolean;
  error: string | null;
  addCustom(file: File): Promise<LoadedFont>;
  removeCustom(id: string): void;
}

function hashBytes(bytes: Uint8Array): string {
  // FNV-1a über Länge und Anfang der Datei: dieselbe Datei ergibt dieselbe ID,
  // damit gespeicherte Entwürfe ihre Schrift nach dem Neuladen wiederfinden.
  let h = 0x811c9dc5 ^ bytes.length;
  const n = Math.min(bytes.length, 65536);
  for (let i = 0; i < n; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function useFonts(): FontsState {
  const [map, setMap] = useState<Map<string, LoadedFont>>(new Map());
  const [pending, setPending] = useState(BUNDLED_FONTS.length);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const put = (lf: LoadedFont) => {
      if (alive) setMap((m) => new Map(m).set(lf.id, lf));
    };
    for (const meta of BUNDLED_FONTS) {
      fetch(`${import.meta.env.BASE_URL}fonts/${meta.file}`)
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.arrayBuffer();
        })
        .then((buf) => put(parseFont(meta, buf)))
        .catch(() => alive && setError(`Schrift „${meta.name}“ konnte nicht geladen werden.`))
        .finally(() => alive && setPending((n) => n - 1));
    }
    void listStoredFonts().then((stored) => {
      for (const s of stored) {
        try {
          put(parseFont({ id: s.id, name: s.name, category: 'Eigene' }, s.data));
        } catch {
          /* beschädigter Eintrag: überspringen */
        }
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const addCustom = useCallback(async (file: File): Promise<LoadedFont> => {
    if (!/\.(ttf|otf)$/i.test(file.name)) throw new Error('Bitte eine TTF- oder OTF-Datei wählen.');
    if (file.size > 12 * 1024 * 1024) throw new Error('Die Schriftdatei ist größer als 12 MB.');
    const data = await file.arrayBuffer();
    const id = `custom-${hashBytes(new Uint8Array(data))}`;
    let lf: LoadedFont;
    try {
      lf = parseFont({ id, name: file.name, category: 'Eigene' }, data);
    } catch {
      throw new Error('Die Datei ließ sich nicht als TTF/OTF-Schrift lesen.');
    }
    lf = { ...lf, name: fontDisplayName(lf.font, file.name.replace(/\.(ttf|otf)$/i, '')) };
    setMap((m) => new Map(m).set(id, lf));
    void putStoredFont({ id, name: lf.name, data });
    return lf;
  }, []);

  const removeCustom = useCallback((id: string) => {
    setMap((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
    clearLayoutCache();
    void deleteStoredFont(id);
  }, []);

  return useMemo(() => {
    const bundled = BUNDLED_FONTS.map((f) => map.get(f.id)).filter((f): f is LoadedFont => !!f);
    const custom = [...map.values()].filter((f) => f.category === 'Eigene').sort((a, b) => a.name.localeCompare(b.name, 'de'));
    return {
      list: [...bundled, ...custom],
      lookup: (id: string) => map.get(id),
      loading: pending > 0,
      error,
      addCustom,
      removeCustom,
    };
  }, [map, pending, error, addCustom, removeCustom]);
}
