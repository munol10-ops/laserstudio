import { memo, useDeferredValue, useMemo, useState } from 'react';
import { compileDesign, type Compiled } from '../compile';
import { PRESETS, PRESET_CATS, presetDesign, type Preset, type PresetCat } from '../templates/presets';
import type { FontLookup } from '../text/fonts';
import { fmt } from './controls';
import { Thumb } from './PartArt';

interface GalleryProps {
  fonts: FontLookup;
  /** Ändert sich, sobald weitere Schriften geladen sind. */
  fontCount: number;
  sample: string;
  onSample(text: string): void;
  onPick(preset: Preset, text: string): void;
  onClose?: () => void;
  onLitho(): void;
}

type Filter = PresetCat | 'alle';

const COUNT: Record<string, number> = { alle: PRESETS.length };
for (const p of PRESETS) COUNT[p.cat] = (COUNT[p.cat] ?? 0) + 1;

const Card = memo(function Card({ preset, compiled, onPick }: { preset: Preset; compiled: Compiled; onPick(p: Preset): void }) {
  return (
    <li>
      <button type="button" className="card" onClick={() => onPick(preset)}>
        <Thumb compiled={compiled} label={`Vorschau ${preset.name}`} />
        <strong>{preset.name}</strong>
        <span>
          {fmt(compiled.size.w, 1)} × {fmt(compiled.size.h, 1)} mm
        </span>
      </button>
    </li>
  );
});

/** Vorlagen-Galerie: jede Karte zeigt die echte Geometrie mit dem eingegebenen Text. */
export function Gallery({ fonts, fontCount, sample, onSample, onPick, onClose, onLitho }: GalleryProps) {
  const [cat, setCat] = useState<Filter>('weihnachten');
  const [query, setQuery] = useState('');
  // Die Karten folgen der Eingabe leicht verzögert, damit das Tippen flüssig bleibt.
  const text = useDeferredValue(sample);
  const q = query.trim().toLowerCase();

  const cards = useMemo(
    () =>
      PRESETS.filter((p) => (q ? p.name.toLowerCase().includes(q) : cat === 'alle' || p.cat === cat)).map((preset) => ({
        preset,
        compiled: compileDesign(presetDesign(preset, text), fonts),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, fonts, fontCount, cat, q],
  );

  return (
    <div className="gallery">
      <div className="gallery-head">
        <div>
          <h2>Vorlage wählen</h2>
          <p>
            {PRESETS.length} Vorlagen. Alle Formen werden berechnet – Maße, Loch, Rahmen, Motive und Text passt du danach an.
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={onLitho}>
            Lithophanie (3D-Druck)
          </button>
          {onClose && (
            <button type="button" className="btn" onClick={onClose}>
              Zurück zum Entwurf
            </button>
          )}
        </div>
      </div>
      <div className="gallery-inputs">
        <label className="gallery-sample">
          <span>Dein Text (Vorschau in allen Vorlagen)</span>
          <input type="text" value={sample} placeholder="z. B. Größe ÄÖÜ ß" maxLength={60} onChange={(e) => onSample(e.target.value)} />
        </label>
        <label className="gallery-sample">
          <span>Vorlage suchen</span>
          <input type="search" value={query} placeholder="z. B. Stern, Hochzeit, Etikett" maxLength={40} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <div className="cats" role="tablist" aria-label="Kategorien">
        {[{ id: 'alle' as Filter, label: 'Alle' }, ...PRESET_CATS].map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={!q && cat === c.id}
            className={`cat${!q && cat === c.id ? ' is-active' : ''}`}
            onClick={() => {
              setCat(c.id);
              setQuery('');
            }}
          >
            {c.label} <small>{COUNT[c.id] ?? 0}</small>
          </button>
        ))}
      </div>
      {cards.length === 0 && <p className="hint">Keine Vorlage gefunden.</p>}
      <ul className="gallery-grid">
        {cards.map(({ preset, compiled }) => (
          <Card key={preset.id} preset={preset} compiled={compiled} onPick={(p) => onPick(p, sample)} />
        ))}
      </ul>
      <button type="button" className="card card-wide" onClick={onLitho}>
        <strong>Lithophanie für den 3D-Drucker</strong>
        <span>Foto hochladen, als Relief umrechnen und als STL speichern – von hinten beleuchtet erscheint das Bild.</span>
      </button>
    </div>
  );
}
