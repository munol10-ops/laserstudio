import { useMemo, useRef, useState } from 'react';
import { MAX_SERIES_NAMES, compileDesign, parseNames, type Compiled, type SeriesLayout } from '../compile';
import { renderPng } from '../export/png';
import { downloadBlob, fileBase, shareBlocker, shareFile } from '../export/share';
import { buildSvg, type Placed } from '../export/svg';
import { bbox, toD } from '../geo/path';
import { roundedRect } from '../geo/shapes';
import { createTextBlock } from '../model/defaults';
import { adaptLayout } from '../model/layout';
import {
  FRAME_LABEL,
  HOLE_LABEL,
  OP_COLOR,
  OP_LABEL,
  WORKSPACES,
  type Align,
  type Curve,
  type Design,
  type FrameStyle,
  type Op,
  type PartParams,
  type TextBlock,
  type WorkspaceId,
} from '../model/types';
import type { Draft } from '../state/storage';
import { getTemplate } from '../templates';
import { buildFrame } from '../templates/frames';
import type { LoadedFont } from '../text/fonts';
import { layoutUnitCached } from '../text/layout';
import { NumField, Section, Segmented, Toggle, fmt } from './controls';
import { PREVIEW_COLOR, Thumb } from './PartArt';
import type { FontsState } from './useFonts';

export type Update = (next: Design, key?: string) => void;
export type Notify = (text: string, kind?: 'info' | 'error') => void;

// ---------------------------------------------------------------------------
// Form: Maße, Loch, Arbeitsfläche
// ---------------------------------------------------------------------------

export function FormPanel({
  design,
  compiled,
  update,
  onGallery,
}: {
  design: Design;
  compiled: Compiled;
  update: Update;
  onGallery(): void;
}) {
  const def = getTemplate(design.templateId);
  const part = compiled.part;
  const ws = WORKSPACES[design.workspace];
  const setPart = (patch: Partial<PartParams>, key: string) =>
    update(adaptLayout(design, def.normalize({ ...design.part, ...patch })), `part:${key}`);
  const derived = def.fields.every((f) => f.key !== 'width') || def.fields.every((f) => f.key !== 'height');

  return (
    <>
      <Section
        title={def.name}
        aside={
          <button type="button" className="btn btn-small" onClick={onGallery}>
            Vorlage wechseln
          </button>
        }
      >
        <div className="field">
          <label htmlFor="design-name">Name des Entwurfs</label>
          <input
            id="design-name"
            type="text"
            value={design.name}
            maxLength={80}
            onChange={(e) => update({ ...design, name: e.target.value }, 'name')}
          />
        </div>
        {def.variants && (
          <Segmented
            label="Form"
            value={part.variant}
            options={def.variants}
            onChange={(variant) => setPart({ variant }, 'variant')}
          />
        )}
        <div className="grid2">
          {def.fields.map((f) => (
            <NumField
              key={f.key}
              label={f.label}
              value={part[f.key]}
              min={f.min}
              max={f.max}
              step={f.step}
              disabled={f.key === 'radius' && part.variant === 'oval'}
              onChange={(v) => setPart({ [f.key]: v }, f.key)}
            />
          ))}
        </div>
        {derived && (
          <p className="hint">
            Außenmaß: {fmt(compiled.size.w)} × {fmt(compiled.size.h)} mm
          </p>
        )}
      </Section>

      <Section title="Aufhängeloch">
        <div className="field">
          <label htmlFor="hole-mode">Position</label>
          <select
            id="hole-mode"
            value={part.hole.mode}
            onChange={(e) => setPart({ hole: { ...part.hole, mode: e.target.value as PartParams['hole']['mode'] } }, 'hole-mode')}
          >
            {def.holeModes.map((m) => (
              <option key={m} value={m}>
                {HOLE_LABEL[m]}
              </option>
            ))}
          </select>
        </div>
        {part.hole.mode !== 'none' && (
          <div className="grid2">
            <NumField
              label="Durchmesser"
              value={part.hole.diameter}
              min={1}
              max={20}
              step={0.5}
              onChange={(diameter) => setPart({ hole: { ...part.hole, diameter } }, 'hole-d')}
            />
            <NumField
              label="Steg zum Rand"
              value={part.hole.margin}
              min={0.5}
              max={50}
              step={0.5}
              onChange={(margin) => setPart({ hole: { ...part.hole, margin } }, 'hole-m')}
            />
          </div>
        )}
        {compiled.notes.map((n) => (
          <p key={n} className="warn">
            {n}
          </p>
        ))}
      </Section>

      <Section title="Arbeitsfläche">
        <Segmented
          label="Modul"
          value={design.workspace}
          options={(Object.keys(WORKSPACES) as WorkspaceId[]).map((id) => ({ value: id, label: WORKSPACES[id].label }))}
          onChange={(workspace) => update({ ...design, workspace }, 'workspace')}
        />
        <div className="grid2">
          <NumField
            label="Position X"
            value={design.pos.x}
            min={-500}
            max={1000}
            step={1}
            onChange={(x) => update({ ...design, pos: { ...design.pos, x } }, 'pos-x')}
          />
          <NumField
            label="Position Y"
            value={design.pos.y}
            min={-500}
            max={1000}
            step={1}
            onChange={(y) => update({ ...design, pos: { ...design.pos, y } }, 'pos-y')}
          />
        </div>
        <button
          type="button"
          className="btn"
          onClick={() =>
            update({
              ...design,
              pos: {
                x: Math.round((ws.width - compiled.size.w) / 2),
                y: Math.round((ws.height - compiled.size.h) / 2),
              },
            })
          }
        >
          Auf der Arbeitsfläche zentrieren
        </button>
        <p className="hint">Die Position dient nur der Kontrolle. Die exportierte Datei enthält das Teil ohne Rand.</p>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Rahmen
// ---------------------------------------------------------------------------

const FRAME_STYLES = Object.keys(FRAME_LABEL) as FrameStyle[];

function FrameSwatch({ style }: { style: FrameStyle }) {
  const d = useMemo(() => {
    const w = 46;
    const h = 30;
    const res = buildFrame(style, 2.2, {
      size: { w, h },
      guide: (inset) => roundedRect(inset, inset, w - 2 * inset, h - 2 * inset, Math.max(0, 4 - inset)),
      anchors: [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ],
    });
    return {
      outline: toD(roundedRect(0, 0, w, h, 4), 2),
      items: res.items.map((i) => ({ op: i.op, d: toD(i.path, 2) })),
    };
  }, [style]);
  return (
    <svg viewBox="-1 -1 48 32" aria-hidden="true">
      <path d={d.outline} fill={PREVIEW_COLOR.material} />
      {d.items.map((i, k) =>
        i.op === 'engrave' ? (
          <path key={k} d={i.d} fill={PREVIEW_COLOR.engrave} />
        ) : (
          <path key={k} d={i.d} fill="none" stroke={PREVIEW_COLOR.score} strokeWidth={0.35} />
        ),
      )}
    </svg>
  );
}

export function FramePanel({ design, compiled, update }: { design: Design; compiled: Compiled; update: Update }) {
  const def = getTemplate(design.templateId);
  const part = compiled.part;
  const setFrame = (patch: Partial<PartParams['frame']>, key: string) =>
    update(adaptLayout(design, def.normalize({ ...design.part, frame: { ...part.frame, ...patch } })), `frame:${key}`);
  const empty = part.frame.style !== 'none' && compiled.frame.length === 0;
  if (def.noFrame) {
    return (
      <Section title="Rahmenstil">
        <p className="hint">Für Figurenformen gibt es keinen umlaufenden Rahmen. Motive kannst du oben frei platzieren.</p>
      </Section>
    );
  }
  return (
    <Section title="Rahmenstil">
      <div className="swatches" role="radiogroup" aria-label="Rahmenstil">
        {FRAME_STYLES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={part.frame.style === s}
            className={`swatch${part.frame.style === s ? ' is-active' : ''}`}
            onClick={() => setFrame({ style: s }, 'style')}
          >
            <FrameSwatch style={s} />
            <span>{FRAME_LABEL[s]}</span>
          </button>
        ))}
      </div>
      {part.frame.style !== 'none' && (
        <NumField
          label="Abstand zum Rand"
          value={part.frame.inset}
          min={0.5}
          max={30}
          step={0.5}
          onChange={(inset) => setFrame({ inset }, 'inset')}
        />
      )}
      {empty && <p className="warn">Für diesen Rahmen ist das Teil zu klein oder der Abstand zu groß.</p>}
      {compiled.notes.map((n) => (
        <p key={n} className="warn">
          {n}
        </p>
      ))}
      <p className="hint">Linien werden geritzt (blau), Punkte und Blätter graviert (schwarz).</p>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

function FontChip({ font, active, onPick }: { font: LoadedFont; active: boolean; onPick(): void }) {
  const preview = useMemo(() => {
    const unit = layoutUnitCached(font, font.name, { tracking: 0, lineHeight: 1.2, align: 'left' });
    if (!unit.ink) return null;
    const b = bbox(unit.path);
    return { d: toD(unit.path, 3), box: `${b.minX} -0.85 ${b.maxX - b.minX} 1.7` };
  }, [font]);
  return (
    <button type="button" role="radio" aria-checked={active} className={`font-chip${active ? ' is-active' : ''}`} onClick={onPick}>
      {preview ? (
        <svg viewBox={preview.box} preserveAspectRatio="xMinYMid meet" aria-hidden="true">
          <path d={preview.d} fill="currentColor" />
        </svg>
      ) : (
        <span>{font.name}</span>
      )}
      <small>
        {font.name} · {font.category}
      </small>
    </button>
  );
}

const OPS: Op[] = ['engrave', 'score', 'cut'];

export function TextPanel({
  design,
  compiled,
  update,
  fonts,
  selection,
  onSelect,
  notify,
}: {
  design: Design;
  compiled: Compiled;
  update: Update;
  fonts: FontsState;
  selection: string | null;
  onSelect(id: string | null): void;
  notify: Notify;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const block = design.texts.find((t) => t.id === selection) ?? design.texts[0];
  const ct = block ? compiled.texts.find((t) => t.id === block.id) : undefined;

  const setBlock = (patch: Partial<TextBlock>, key: string) => {
    if (!block) return;
    update({ ...design, texts: design.texts.map((t) => (t.id === block.id ? { ...t, ...patch } : t)) }, `text:${block.id}:${key}`);
  };

  const addBlock = () => {
    // Neuen Block unter den vorhandenen Text setzen, sofern dort im Teil noch Platz ist.
    const size = 4;
    let y = 0;
    if (compiled.texts.length > 0) {
      const lowest = Math.max(...compiled.texts.map((t) => t.box.maxY));
      const candidate = lowest + 2 + size / 2;
      if (candidate + size / 2 <= compiled.size.h - 1) y = Math.round((candidate - compiled.fit.cy) * 10) / 10;
    }
    const nb = createTextBlock({
      text: 'Neuer Text',
      autoFit: design.texts.length === 0,
      size,
      y,
      fontId: block?.fontId,
    });
    update({ ...design, texts: [...design.texts, nb] });
    onSelect(nb.id);
  };

  const removeBlock = () => {
    if (!block) return;
    const texts = design.texts.filter((t) => t.id !== block.id);
    update({ ...design, texts });
    onSelect(texts[0]?.id ?? null);
  };

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const lf = await fonts.addCustom(file);
      if (block) setBlock({ fontId: lf.id }, 'font');
      notify(`Schrift „${lf.name}“ hinzugefügt.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Die Schrift konnte nicht geladen werden.', 'error');
    }
  };

    return (
    <>
      <Section
        title="Textblöcke"
        aside={
          <button type="button" className="btn btn-small" onClick={addBlock}>
            + Text
          </button>
        }
      >
        {design.texts.length === 0 && <p className="hint">Noch kein Text. Mit „+ Text“ legst du einen Block an.</p>}
        <div className="chips">
          {design.texts.map((t, i) => (
            <button
              key={t.id}
              type="button"
              className={`chip${block?.id === t.id ? ' is-active' : ''}`}
              onClick={() => onSelect(t.id)}
            >
              <i style={{ background: OP_COLOR[t.op] }} />
              {t.text.split('\n')[0]?.slice(0, 18) || `Text ${i + 1}`}
            </button>
          ))}
        </div>
      </Section>

      {block && (
        <>
          <Section title="Inhalt">
            <div className="field">
              <label htmlFor="text-content">Text (mehrzeilig mit Eingabetaste)</label>
              <textarea
                id="text-content"
                rows={3}
                value={block.text}
                spellCheck={false}
                onChange={(e) => setBlock({ text: e.target.value }, 'content')}
              />
            </div>
            {ct && ct.missing.length > 0 && (
              <p className="warn">
                Diese Schrift enthält folgende Zeichen nicht, sie werden ausgelassen: {ct.missing.join(' ')}
              </p>
            )}
            {ct?.fontMissing && !fonts.loading && (
              <p className="warn">Die gewählte Schrift ist nicht mehr vorhanden – es wird eine Ersatzschrift benutzt.</p>
            )}
            <Segmented<Op>
              label="Bearbeitung"
              value={block.op}
              options={OPS.map((op) => ({
                value: op,
                label: (
                  <>
                    <i className="dot" style={{ background: OP_COLOR[op] }} />
                    {OP_LABEL[op]}
                  </>
                ),
              }))}
              onChange={(op) => setBlock({ op }, 'op')}
            />
            {block.op === 'cut' && (
              <p className="hint">
                Beim Schneiden fallen Innenflächen heraus (z. B. in O, A, B). Die Schrift „Stardos Stencil“ hat dafür
                Stege.
              </p>
            )}
            {block.op !== 'engrave' && (
              <>
                <Toggle
                  label="Überlappende Buchstaben vereinigen"
                  checked={block.weld}
                  onChange={(weld) => setBlock({ weld }, 'weld')}
                />
                <p className="hint">
                  {block.weld
                    ? 'Berührende Buchstaben (Schreibschriften) werden zu einer durchgehenden Kontur.'
                    : 'Jeder Buchstabe behält seine eigene Kontur; bei Schreibschriften kreuzen sich die Linien.'}
                </p>
              </>
            )}
          </Section>

          <Section
            title="Schrift"
            aside={
              <>
                <button type="button" className="btn btn-small" onClick={() => fileRef.current?.click()}>
                  TTF/OTF laden
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".ttf,.otf,font/ttf,font/otf"
                  hidden
                  onChange={(e) => {
                    void onUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </>
            }
          >
            {fonts.loading && <p className="hint">Schriften werden geladen …</p>}
            {fonts.error && <p className="warn">{fonts.error}</p>}
            <div className="font-grid" role="radiogroup" aria-label="Schriftart">
              {fonts.list.map((f) => (
                <div key={f.id} className="font-cell">
                  <FontChip font={f} active={block.fontId === f.id} onPick={() => setBlock({ fontId: f.id }, 'font')} />
                  {f.category === 'Eigene' && (
                    <button
                      type="button"
                      className="font-remove"
                      aria-label={`Schrift ${f.name} entfernen`}
                      onClick={() => {
                        if (window.confirm(`Eigene Schrift „${f.name}“ aus der App entfernen?`)) fonts.removeCustom(f.id);
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Section>

          <Section title="Verlauf">
            <Segmented<Curve>
              label="Textverlauf"
              value={block.curve}
              options={[
                { value: 'none', label: 'Gerade' },
                { value: 'top', label: 'Bogen oben' },
                { value: 'bottom', label: 'Bogen unten' },
              ]}
              onChange={(curve) => setBlock({ curve }, 'curve')}
            />
            {block.curve !== 'none' && (
              <>
                <Toggle
                  label="Radius automatisch aus der Vorlage"
                  checked={!(block.curveRadius > 0)}
                  onChange={(auto) =>
                    setBlock({ curveRadius: auto ? 0 : Math.round((ct?.radius ?? 20) * 10) / 10 }, 'radius-auto')
                  }
                />
                <NumField
                  label="Radius der Grundlinie"
                  value={Math.round((ct?.radius ?? block.curveRadius) * 100) / 100}
                  min={2}
                  max={500}
                  step={0.5}
                  disabled={!(block.curveRadius > 0)}
                  onChange={(curveRadius) => setBlock({ curveRadius }, 'radius')}
                />
                <p className="hint">
                  Der Kreismittelpunkt liegt in der Mitte des Textbereichs (verschiebbar über „Position“). Bei mehreren
                  Zeilen gilt der Radius für die äußerste.
                </p>
              </>
            )}
          </Section>

          <Section title="Größe und Satz">
            <Toggle
              label="Automatisch in die Vorlage einpassen"
              checked={block.autoFit}
              onChange={(autoFit) => setBlock({ autoFit, size: ct ? Math.round(ct.size * 10) / 10 : block.size }, 'autofit')}
            />
            <div className="grid2">
              <NumField
                label="Versalhöhe"
                value={ct ? Math.round(ct.size * 100) / 100 : block.size}
                min={1}
                max={150}
                step={0.5}
                disabled={block.autoFit}
                hint={block.autoFit ? 'wird automatisch bestimmt' : 'Höhe eines Großbuchstabens'}
                onChange={(size) => setBlock({ size, autoFit: false }, 'size')}
              />
              <NumField
                label="Laufweite"
                value={block.tracking}
                min={-20}
                max={100}
                step={1}
                unit="%"
                onChange={(tracking) => setBlock({ tracking }, 'tracking')}
              />
              <NumField
                label="Zeilenabstand"
                value={block.lineHeight}
                min={0.6}
                max={3}
                step={0.05}
                unit="×"
                onChange={(lineHeight) => setBlock({ lineHeight }, 'lh')}
              />
            </div>
            {block.curve === 'none' && block.autoFit && (
              <>
                <Toggle
                  label="Eigenes Textfeld statt ganzer Vorlage"
                  checked={!!block.box}
                  onChange={(on) =>
                    setBlock(
                      { box: on ? { w: Math.round(compiled.fit.rx * 2 * 10) / 10, h: Math.round(compiled.fit.ry * 10) / 10 } : null },
                      'box',
                    )
                  }
                />
                {block.box && (
                  <div className="grid2">
                    <NumField
                      label="Feldbreite"
                      value={block.box.w}
                      min={2}
                      max={500}
                      step={0.5}
                      onChange={(w) => setBlock({ box: { w, h: block.box?.h ?? 10 } }, 'box-w')}
                    />
                    <NumField
                      label="Feldhöhe"
                      value={block.box.h}
                      min={2}
                      max={500}
                      step={0.5}
                      onChange={(h) => setBlock({ box: { w: block.box?.w ?? 20, h } }, 'box-h')}
                    />
                  </div>
                )}
                <p className="hint">
                  {block.box
                    ? 'Der Text wird in dieses Feld eingepasst (gestrichelt in der Vorschau), damit daneben Platz für Motive bleibt.'
                    : 'Der Text nutzt den ganzen Textbereich der Vorlage.'}
                </p>
              </>
            )}
            <Segmented<Align>
              label="Ausrichtung"
              value={block.align}
              options={[
                { value: 'left', label: 'Links' },
                { value: 'center', label: 'Mitte' },
                { value: 'right', label: 'Rechts' },
              ]}
              onChange={(align) => setBlock({ align }, 'align')}
            />
          </Section>

          <Section title="Position">
            <div className="grid2">
              <NumField
                label="Versatz X"
                value={block.x}
                min={-500}
                max={500}
                step={0.5}
                onChange={(x) => setBlock({ x }, 'x')}
              />
              <NumField
                label="Versatz Y"
                value={block.y}
                min={-500}
                max={500}
                step={0.5}
                onChange={(y) => setBlock({ y }, 'y')}
              />
            </div>
            <div className="row">
              <button type="button" className="btn" onClick={() => setBlock({ x: 0, y: 0 }, 'center')}>
                Im Textbereich zentrieren
              </button>
              <button type="button" className="btn btn-danger" onClick={removeBlock}>
                Textblock entfernen
              </button>
            </div>
          </Section>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function ExportPanel({
  design,
  compiled,
  warning,
  notify,
}: {
  design: Design;
  compiled: Compiled;
  warning: string | null;
  notify: Notify;
}) {
  const [busy, setBusy] = useState(false);
  const out = useMemo(() => buildSvg(compiled), [compiled]);
  const base = fileBase(design.name);
  const blocker = shareBlocker();
  const svgBlob = () => new Blob([out.svg], { type: 'image/svg+xml' });

  const share = async (blob: Blob, name: string) => {
    try {
      const res = await shareFile(blob, name, design.name);
      if (res === 'unsupported') {
        notify('Der Browser kann diese Datei nicht teilen – sie wird stattdessen heruntergeladen.');
        downloadBlob(blob, name);
      }
    } catch {
      notify('Teilen wurde vom Browser abgelehnt – die Datei wird stattdessen heruntergeladen.', 'error');
      downloadBlob(blob, name);
    }
  };

  const png = async (mode: 'download' | 'share') => {
    setBusy(true);
    try {
      const res = await renderPng(compiled, 300);
      if (res.dpi < 300) notify(`Das Bild ist sehr groß und wurde mit ${res.dpi} dpi statt 300 dpi erzeugt.`);
      if (mode === 'share') await share(res.blob, `${base}.png`);
      else downloadBlob(res.blob, `${base}.png`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'PNG-Export fehlgeschlagen.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section title="Datei für den xTool M2">
        {warning && (
          <p className="warn" role="alert">
            {warning}
          </p>
        )}
        {compiled.notes.map((n) => (
          <p key={n} className="warn">
            {n}
          </p>
        ))}
        <dl className="facts">
          <div>
            <dt>Sollmaß nach dem Import</dt>
            <dd>
              {fmt(out.width)} × {fmt(out.height)} mm
            </dd>
          </div>
          <div>
            <dt>Inhalt</dt>
            <dd>
              {out.pathCount} Pfade, {out.nodeCount} Knoten
            </dd>
          </div>
        </dl>
        <div className="export-buttons">
          <button type="button" className="btn btn-primary" onClick={() => downloadBlob(svgBlob(), `${base}.svg`)}>
            SVG herunterladen
          </button>
          <button type="button" className="btn" disabled={!!blocker} onClick={() => void share(svgBlob(), `${base}.svg`)}>
            SVG teilen
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => void png('download')}>
            {busy ? 'PNG wird erzeugt …' : 'PNG (300 dpi) herunterladen'}
          </button>
          <button type="button" className="btn" disabled={busy || !!blocker} onClick={() => void png('share')}>
            PNG teilen
          </button>
        </div>
        {blocker && <p className="hint">{blocker}</p>}
      </Section>

      <Section title="So geht es in xTool Studio weiter">
        <ol className="steps">
          <li>SVG importieren und die Größe mit dem Sollmaß oben vergleichen.</li>
          <li>
            Je Farbe die Bearbeitungsart zuweisen – das macht xTool nicht von selbst:
            <ul className="legend legend-block">
              <li>
                <i style={{ background: OP_COLOR.cut }} /> Rot <code>#FF0000</code>, nur Kontur → Schneiden
              </li>
              <li>
                <i style={{ background: OP_COLOR.score }} /> Blau <code>#0000FF</code>, nur Kontur → Ritzen
              </li>
              <li>
                <i style={{ background: OP_COLOR.engrave, outline: '1px solid #666' }} /> Schwarz <code>#000000</code>,
                gefüllt → Gravieren
              </li>
            </ul>
          </li>
          <li>Leistung und Geschwindigkeit passend zum Material einstellen.</li>
        </ol>
        <p className="hint">
          Das PNG ist ein Schwarz-Weiß-Bild mit 300 dpi als Ausweg, falls der SVG-Import scheitert. Es enthält keine
          Unterscheidung nach Bearbeitungsart.
        </p>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Entwürfe
// ---------------------------------------------------------------------------

export function DraftsPanel({
  design,
  drafts,
  fonts,
  onSave,
  onLoad,
  onDuplicate,
  onDelete,
}: {
  design: Design;
  drafts: Draft[];
  fonts: FontsState;
  onSave(): void;
  onLoad(d: Draft): void;
  onDuplicate(d: Draft): void;
  onDelete(d: Draft): void;
}) {
  const saved = drafts.some((d) => d.id === design.id);
  const thumbs = useMemo(
    () => drafts.map((d) => ({ draft: d, compiled: compileDesign(d.design, fonts.lookup) })),
    [drafts, fonts.lookup],
  );
  return (
    <Section
      title="Entwürfe"
      aside={
        <button type="button" className="btn btn-small btn-primary" onClick={onSave}>
          {saved ? 'Entwurf aktualisieren' : 'Als Entwurf speichern'}
        </button>
      }
    >
      <p className="hint">
        Entwürfe liegen nur in diesem Browser (localStorage). Der aktuelle Arbeitsstand wird zusätzlich automatisch
        gemerkt.
      </p>
      {drafts.length === 0 && <p className="hint">Noch keine gespeicherten Entwürfe.</p>}
      <ul className="drafts">
        {thumbs.map(({ draft, compiled }) => (
          <li key={draft.id} className={draft.id === design.id ? 'is-current' : ''}>
            <Thumb compiled={compiled} label={`Vorschau ${draft.name}`} />
            <div className="draft-info">
              <strong>{draft.name}</strong>
              <span>
                {getTemplate(draft.design.templateId).name} ·{' '}
                {new Date(draft.updatedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
              <div className="row">
                <button type="button" className="btn btn-small" onClick={() => onLoad(draft)}>
                  Öffnen
                </button>
                <button type="button" className="btn btn-small" onClick={() => onDuplicate(draft)}>
                  Duplizieren
                </button>
                <button type="button" className="btn btn-small btn-danger" onClick={() => onDelete(draft)}>
                  Löschen
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Serie
// ---------------------------------------------------------------------------

export function SeriesPanel({
  design,
  update,
  layout,
  sheetIndex,
  onSheet,
  notify,
}: {
  design: Design;
  update: Update;
  layout: SeriesLayout;
  sheetIndex: number;
  onSheet(index: number): void;
  notify: Notify;
}) {
  const [busy, setBusy] = useState(false);
  const series = design.series;
  const setSeries = (patch: Partial<Design['series']>, key: string) =>
    update({ ...design, series: { ...series, ...patch } }, `series:${key}`);
  const total = parseNames(series.names).length;
  const sheet = layout.sheets[Math.min(sheetIndex, layout.sheets.length - 1)];
  const base = fileBase(design.name);
  const blocker = shareBlocker();
  const many = layout.sheets.length > 1;

  const placed = (index: number): Placed[] =>
    (layout.sheets[index]?.items ?? []).map((i) => ({ compiled: i.compiled, dx: i.x, dy: i.y }));
  const fileName = (index: number, ext: string) => (many ? `${base}-Serie-Bogen-${index + 1}.${ext}` : `${base}-Serie.${ext}`);

  // Größe des Bogens ohne den (langsameren) Export zu bauen.
  const extent = useMemo(() => {
    if (!sheet) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const it of sheet.items) {
      minX = Math.min(minX, it.x + it.compiled.bbox.minX);
      minY = Math.min(minY, it.y + it.compiled.bbox.minY);
      maxX = Math.max(maxX, it.x + it.compiled.bbox.maxX);
      maxY = Math.max(maxY, it.y + it.compiled.bbox.maxY);
    }
    return { w: maxX - minX, h: maxY - minY };
  }, [sheet]);

  /** Erst die Anzeige aktualisieren lassen, dann rechnen (große Bögen brauchen einen Moment). */
  const run = (job: () => Promise<void> | void) => {
    setBusy(true);
    window.setTimeout(() => {
      void Promise.resolve()
        .then(job)
        .catch((err: unknown) => notify(err instanceof Error ? err.message : 'Export fehlgeschlagen.', 'error'))
        .finally(() => setBusy(false));
    }, 30);
  };

  const svgBlob = (index: number) => new Blob([buildSvg(placed(index)).svg], { type: 'image/svg+xml' });

  const shareSvg = (index: number) =>
    run(async () => {
      const blob = svgBlob(index);
      try {
        const res = await shareFile(blob, fileName(index, 'svg'), design.name);
        if (res === 'unsupported') downloadBlob(blob, fileName(index, 'svg'));
      } catch {
        notify('Teilen wurde vom Browser abgelehnt – die Datei wird stattdessen heruntergeladen.', 'error');
        downloadBlob(blob, fileName(index, 'svg'));
      }
    });

  const downloadAll = () =>
    run(async () => {
      for (let i = 0; i < layout.sheets.length; i++) {
        downloadBlob(svgBlob(i), fileName(i, 'svg'));
        // kurze Pause: Browser blockieren sonst mehrere Downloads auf einmal
        await new Promise((r) => window.setTimeout(r, 350));
      }
    });

  const png = (index: number) =>
    run(async () => {
      const res = await renderPng(placed(index), 300);
      if (res.dpi < 300) notify(`Der Bogen ist sehr groß und wurde mit ${res.dpi} dpi statt 300 dpi erzeugt.`);
      downloadBlob(res.blob, fileName(index, 'png'));
    });

  return (
    <>
      <Section title="Namensliste">
        <div className="field">
          <label htmlFor="series-names">Ein Name je Zeile (Liste einfügen)</label>
          <textarea
            id="series-names"
            rows={6}
            value={series.names}
            spellCheck={false}
            placeholder={'Anna\nBjörn\nCäcilie'}
            onChange={(e) => setSeries({ names: e.target.value }, 'names')}
          />
          <p className="hint">
            {total === 1 ? '1 Name' : `${total} Namen`} – je Name entsteht ein Teil. Alles andere stammt aus dem Entwurf
            in den übrigen Reitern.
          </p>
        </div>
        {design.texts.length > 1 && (
          <div className="field">
            <label htmlFor="series-block">Namen einsetzen in Textblock</label>
            <select
              id="series-block"
              value={design.texts.find((t) => t.id === series.blockId)?.id ?? design.texts[0]!.id}
              onChange={(e) => setSeries({ blockId: e.target.value }, 'block')}
            >
              {design.texts.map((t, i) => (
                <option key={t.id} value={t.id}>
                  {`Text ${i + 1}: ${t.text.split('\n')[0]?.slice(0, 24) || '(leer)'}`}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid2">
          <NumField label="Abstand der Teile" value={series.gap} min={0} max={50} step={0.5} onChange={(gap) => setSeries({ gap }, 'gap')} />
          <NumField label="Rand zur Fläche" value={series.margin} min={0} max={100} step={1} onChange={(margin) => setSeries({ margin }, 'margin')} />
        </div>
      </Section>

      <Section title="Anordnung">
        {layout.message && <p className={total > 0 ? 'warn' : 'hint'}>{layout.message}</p>}
        {layout.truncated && (
          <p className="warn">Es werden nur die ersten {MAX_SERIES_NAMES} Namen verarbeitet.</p>
        )}
        {layout.sheets.length > 0 && (
          <>
            <dl className="facts">
              <div>
                <dt>Arbeitsfläche</dt>
                <dd>{WORKSPACES[design.workspace].label}</dd>
              </div>
              <div>
                <dt>Raster</dt>
                <dd>
                  {layout.cols} × {layout.rows} = {layout.perSheet} Teile je Bogen
                </dd>
              </div>
              <div>
                <dt>Rastermaß</dt>
                <dd>
                  {fmt(layout.cell.w)} × {fmt(layout.cell.h)} mm
                </dd>
              </div>
              <div>
                <dt>Bögen</dt>
                <dd>
                  {layout.sheets.length} für {layout.names.length} {layout.names.length === 1 ? 'Teil' : 'Teile'}
                </dd>
              </div>
            </dl>
            {many && (
              <div className="chips" role="radiogroup" aria-label="Bogen wählen">
                {layout.sheets.map((sh, i) => (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    aria-checked={i === sheetIndex}
                    className={`chip${i === sheetIndex ? ' is-active' : ''}`}
                    onClick={() => onSheet(i)}
                  >
                    Bogen {i + 1} ({sh.items.length})
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </Section>

      {sheet && extent && (
        <Section title={many ? `Export Bogen ${Math.min(sheetIndex, layout.sheets.length - 1) + 1}` : 'Export der Serie'}>
          <dl className="facts">
            <div>
              <dt>Sollmaß nach dem Import</dt>
              <dd>
                {fmt(extent.w)} × {fmt(extent.h)} mm
              </dd>
            </div>
            <div>
              <dt>Teile</dt>
              <dd>{sheet.items.length}</dd>
            </div>
          </dl>
          <div className="export-buttons">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => run(() => downloadBlob(svgBlob(sheetIndex), fileName(sheetIndex, 'svg')))}
            >
              {busy ? 'Wird erzeugt …' : 'SVG herunterladen'}
            </button>
            <button type="button" className="btn" disabled={busy || !!blocker} onClick={() => shareSvg(sheetIndex)}>
              SVG teilen
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => png(sheetIndex)}>
              PNG (300 dpi) herunterladen
            </button>
            {many && (
              <button type="button" className="btn" disabled={busy} onClick={downloadAll}>
                Alle {layout.sheets.length} Bögen als SVG
              </button>
            )}
          </div>
          <p className="hint">
            Die Datei enthält die Teile im Raster ohne Rand; Farb-Konvention und Reihenfolge wie beim Einzelteil
            (alle Gravuren, dann Ritzlinien, dann Schnitte von innen nach außen).
          </p>
        </Section>
      )}
    </>
  );
}
