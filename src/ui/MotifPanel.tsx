import { memo, useState } from 'react';
import { FIGURES, FIGURE_GROUP_LABEL, figurePath, getFigure, type FigureGroup } from '../art/figures';
import { MAX_MOTIF_SIZE, MIN_MOTIF_SIZE, type Compiled } from '../compile';
import { toD } from '../geo/path';
import { createMotif } from '../model/defaults';
import { OP_COLOR, OP_LABEL, type Design, type Motif, type Op } from '../model/types';
import { NumField, Section, Segmented } from './controls';
import { snapAngle } from './Stage';

type Update = (next: Design, key?: string) => void;

const GROUPS = Object.keys(FIGURE_GROUP_LABEL) as FigureGroup[];
const OPS: Op[] = ['engrave', 'score', 'cut'];
export const MAX_MOTIFS = 60;

/** Kleine Vorschau einer Figur. */
export const FigureIcon = memo(function FigureIcon({ id }: { id: string }) {
  const u = figurePath(id);
  if (!u) return null;
  return (
    <svg viewBox="-0.56 -0.56 1.12 1.12" aria-hidden="true">
      <path d={toD(u.path, 3)} fill="currentColor" />
    </svg>
  );
});

/** Motive: Liste, Figurenauswahl, Größe, Drehung, Bearbeitungsart und Position. */
export function MotifPanel({
  design,
  compiled,
  update,
  selection,
  onSelect,
}: {
  design: Design;
  compiled: Compiled;
  update: Update;
  selection: string | null;
  onSelect(id: string | null): void;
}) {
  const motif = design.motifs.find((m) => m.id === selection);
  const [group, setGroup] = useState<FigureGroup>(() => getFigure(motif?.figure ?? '')?.group ?? 'weihnachten');
  const full = design.motifs.length >= MAX_MOTIFS;

  const setMotif = (patch: Partial<Motif>, key: string) => {
    if (!motif) return;
    update({ ...design, motifs: design.motifs.map((m) => (m.id === motif.id ? { ...m, ...patch } : m)) }, `motif:${motif.id}:${key}`);
  };

  const add = (figure: string) => {
    if (full) return;
    // Neue Motive kommen in die Mitte des Textbereichs, mit einem Drittel seiner kleineren Seite.
    const fit = compiled.fit;
    const size = Math.max(MIN_MOTIF_SIZE, Math.round(Math.min(fit.rx, fit.ry) * 0.7 * 10) / 10);
    const m = createMotif({
      figure,
      size,
      x: Math.round((fit.cx - compiled.size.w / 2) * 10) / 10,
      y: Math.round((fit.cy - compiled.size.h / 2) * 10) / 10,
    });
    update({ ...design, motifs: [...design.motifs, m] });
    onSelect(m.id);
  };

  const remove = () => {
    if (!motif) return;
    update({ ...design, motifs: design.motifs.filter((m) => m.id !== motif.id) });
    onSelect(null);
  };

  const pick = (figure: string) => (motif ? setMotif({ figure }, 'figure') : add(figure));

  return (
    <>
      <Section
        title="Motive"
        aside={
          motif ? (
            <button type="button" className="btn btn-small" onClick={() => onSelect(null)}>
              + weiteres Motiv
            </button>
          ) : undefined
        }
      >
        {design.motifs.length > 0 && (
          <div className="chips">
            {design.motifs.map((m) => (
              <button key={m.id} type="button" className={`chip chip-figure${motif?.id === m.id ? ' is-active' : ''}`} onClick={() => onSelect(m.id)}>
                <FigureIcon id={m.figure} />
                {getFigure(m.figure)?.name ?? 'Motiv'}
              </button>
            ))}
          </div>
        )}
        <p className="hint">
          {motif
            ? 'Tippe unten eine Figur an, um das gewählte Motiv zu tauschen. In der Vorschau lässt es sich ziehen, an den Ecken skalieren und am runden Griff drehen.'
            : full
              ? `Mehr als ${MAX_MOTIFS} Motive sind nicht möglich.`
              : 'Tippe eine Figur an, um sie als Motiv einzufügen.'}
        </p>
        <div className="field">
          <label htmlFor="figure-group">Gruppe</label>
          <select id="figure-group" value={group} onChange={(e) => setGroup(e.target.value as FigureGroup)}>
            {GROUPS.map((g) => (
              <option key={g} value={g}>
                {FIGURE_GROUP_LABEL[g]}
              </option>
            ))}
          </select>
        </div>
        <div className="figure-grid" role="group" aria-label="Figuren">
          {FIGURES.filter((f) => f.group === group).map((f) => (
            <button
              key={f.id}
              type="button"
              className={`figure-cell${motif?.figure === f.id ? ' is-active' : ''}`}
              disabled={!motif && full}
              aria-pressed={motif?.figure === f.id}
              title={f.name}
              onClick={() => pick(f.id)}
            >
              <FigureIcon id={f.id} />
              <span>{f.name}</span>
            </button>
          ))}
        </div>
      </Section>

      {motif && (
        <Section title="Gewähltes Motiv">
          <Segmented<Op>
            label="Bearbeitung"
            value={motif.op}
            options={OPS.map((op) => ({
              value: op,
              label: (
                <>
                  <i className="dot" style={{ background: OP_COLOR[op] }} />
                  {OP_LABEL[op]}
                </>
              ),
            }))}
            onChange={(op) => setMotif({ op }, 'op')}
          />
          {motif.op === 'cut' && <p className="hint">Beim Schneiden fällt das Motiv als Durchbruch heraus; Innenflächen gehen dabei verloren.</p>}
          <div className="grid2">
            <NumField label="Größe" value={motif.size} min={MIN_MOTIF_SIZE} max={MAX_MOTIF_SIZE} step={0.5} hint="längere Seite" onChange={(size) => setMotif({ size }, 'size')} />
            <NumField label="Drehung" value={motif.rotation} min={-360} max={360} step={5} unit="°" onChange={(rotation) => setMotif({ rotation }, 'rot')} />
            <NumField label="Versatz X" value={motif.x} min={-500} max={500} step={0.5} onChange={(x) => setMotif({ x }, 'x')} />
            <NumField label="Versatz Y" value={motif.y} min={-500} max={500} step={0.5} onChange={(y) => setMotif({ y }, 'y')} />
          </div>
          <div className="field">
            <span className="field-label">Schnell drehen</span>
            <div className="row">
              {[-90, -15, 15, 90].map((step) => (
                <button
                  key={step}
                  type="button"
                  className="btn btn-small"
                  aria-label={`${Math.abs(step)} Grad ${step < 0 ? 'gegen den' : 'im'} Uhrzeigersinn drehen`}
                  onClick={() => setMotif({ rotation: snapAngle(motif.rotation + step, 0) }, `rot${step}`)}
                >
                  {step < 0 ? '↺' : '↻'} {Math.abs(step)}°
                </button>
              ))}
              <button type="button" className="btn btn-small" disabled={motif.rotation === 0} onClick={() => setMotif({ rotation: 0 }, 'rot0')}>
                Gerade
              </button>
            </div>
          </div>
          <p className="hint">
            In der Vorschau drehst du das Motiv am runden Griff über dem Auswahlrahmen; bei 0°, 45°, 90° … rastet es ein. Der Versatz
            bezieht sich auf die Mitte des Teils.
          </p>
          <div className="row">
            <button type="button" className="btn" onClick={() => setMotif({ x: 0, y: 0 }, 'center')}>
              In die Mitte des Teils
            </button>
            <button type="button" className="btn btn-danger" onClick={remove}>
              Motiv entfernen
            </button>
          </div>
        </Section>
      )}
    </>
  );
}
