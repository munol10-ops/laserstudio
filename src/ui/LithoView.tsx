import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { downloadBlob, fileBase } from '../export/share';
import { loadSourceImage, sampleGray, type SourceImage } from '../litho/image';
import {
  DEFAULT_LITHO,
  LITHO_LIMITS as L,
  buildStl,
  normalizeLitho,
  planLitho,
  renderPreview,
  thicknessGrid,
  volumeOf,
  type LithoParams,
  type PreviewMode,
} from '../litho/litho';
import { NumField, Section, Toggle, fmt } from './controls';
import type { Notify } from './panels';

const STORE_KEY = 'laserstudio.litho.v1';
/** Breite der Vorschau in Stützpunkten; der Export rechnet mit der eingestellten Rasterweite. */
const PREVIEW_COLS = 460;
/** Dichte von PLA in g/cm³ für die Materialschätzung. */
const PLA_DENSITY = 1.24;

function loadParams(): LithoParams {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return DEFAULT_LITHO;
    const v = JSON.parse(raw) as Partial<Record<keyof LithoParams, unknown>>;
    const num = (k: keyof LithoParams) => (typeof v[k] === 'number' ? (v[k] as number) : (DEFAULT_LITHO[k] as number));
    const bool = (k: keyof LithoParams) => (typeof v[k] === 'boolean' ? (v[k] as boolean) : (DEFAULT_LITHO[k] as boolean));
    return normalizeLitho({
      width: num('width'),
      minThickness: num('minThickness'),
      maxThickness: num('maxThickness'),
      pitch: num('pitch'),
      autoLevels: bool('autoLevels'),
      gamma: num('gamma'),
      invert: bool('invert'),
      mirror: bool('mirror'),
      border: num('border'),
      borderThickness: num('borderThickness'),
      upright: bool('upright'),
    });
  } catch {
    return DEFAULT_LITHO;
  }
}

const fmtBytes = (n: number): string => (n >= 1e6 ? `${fmt(n / 1e6, 1)} MB` : `${fmt(n / 1e3, 0)} kB`);

interface LithoViewProps {
  notify: Notify;
  onBack(): void;
}

/** Lithophanie für den 3D-Druck: Bild hochladen, Relief einstellen, STL herunterladen. */
export function LithoView({ notify, onBack }: LithoViewProps) {
  const [params, setParams] = useState<LithoParams>(loadParams);
  const [source, setSource] = useState<SourceImage | null>(null);
  const [mode, setMode] = useState<PreviewMode>('light');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const set = (patch: Partial<LithoParams>) => setParams((p) => normalizeLitho({ ...p, ...patch }));

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(params));
      } catch {
        // Speichern ist hier nur Komfort.
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [params]);

  const aspect = source ? source.width / source.height : 4 / 3;
  const plan = useMemo(() => planLitho(params, aspect), [params, aspect]);

  // Vorschau: gleiches Verfahren wie der Export, nur mit gröberem Raster.
  const previewPlan = useMemo(
    () => planLitho(params, aspect, Math.max(params.pitch, (params.width + 2 * params.border) / PREVIEW_COLS)),
    [params, aspect],
  );
  const previewGray = useMemo(
    () => (source ? sampleGray(source, previewPlan.imgCols, previewPlan.imgRows) : null),
    [source, previewPlan.imgCols, previewPlan.imgRows],
  );
  const previewGrid = useMemo(
    () => (previewGray ? thicknessGrid(previewPlan, previewGray, params) : null),
    [previewGray, previewPlan, params],
  );
  const volume = useMemo(() => (previewGrid ? volumeOf(previewGrid) / 1000 : null), [previewGrid]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !previewGrid) return;
    const { nx, ny } = previewGrid.plan;
    canvas.width = nx;
    canvas.height = ny;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(nx, ny);
    img.data.set(renderPreview(previewGrid, params, mode));
    ctx.putImageData(img, 0, 0);
  }, [previewGrid, params, mode]);

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    try {
      setSource(await loadSourceImage(file));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Das Bild konnte nicht geladen werden.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void openFile(e.dataTransfer.files[0]);
  };

  const exportStl = () => {
    if (!source || plan.tooLarge) return;
    setBusy(true);
    // Erst die Anzeige aktualisieren lassen, dann rechnen.
    window.setTimeout(() => {
      try {
        const gray = sampleGray(source, plan.imgCols, plan.imgRows);
        const stl = buildStl(thicknessGrid(plan, gray, params), params.upright);
        const base = fileBase(source.name.replace(/\.[^.]+$/, '')) || 'bild';
        const name = `${base}-lithophanie-${Math.round(plan.outerW)}x${Math.round(plan.outerH)}mm.stl`;
        downloadBlob(new Blob([stl.buffer], { type: 'model/stl' }), name);
        notify(`${name} erzeugt (${fmtBytes(stl.buffer.byteLength)}).`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Die STL-Datei konnte nicht erzeugt werden.', 'error');
      } finally {
        setBusy(false);
      }
    }, 30);
  };

  const lowRes = source && source.width < plan.imgCols;

  return (
    <div className="app app-editor">
      <header className="topbar">
        <h1>
          <span className="logo" aria-hidden="true" />
          LaserStudio
          <span className="topbar-sub">Lithophanie</span>
        </h1>
        <div className="topbar-actions">
          <button type="button" className="btn" onClick={onBack}>
            Zurück
          </button>
          <button type="button" className="btn btn-primary" disabled={!source || busy || plan.tooLarge} onClick={exportStl}>
            STL
          </button>
        </div>
      </header>

      <main className="workspace">
        <div
          className={`stage litho-stage${dragOver ? ' is-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          {source ? (
            <>
              <canvas ref={canvasRef} className="litho-canvas" role="img" aria-label="Vorschau der Lithophanie" />
              <div className="stage-tools" role="radiogroup" aria-label="Ansicht">
                <button type="button" role="radio" aria-checked={mode === 'light'} className={mode === 'light' ? 'is-active' : ''} onClick={() => setMode('light')}>
                  Durchlicht
                </button>
                <button type="button" role="radio" aria-checked={mode === 'relief'} className={mode === 'relief' ? 'is-active' : ''} onClick={() => setMode('relief')}>
                  Relief
                </button>
              </div>
              <span className="litho-size">
                {fmt(plan.outerW, 1)} × {fmt(plan.outerH, 1)} mm
              </span>
            </>
          ) : (
            <div className="litho-empty">
              <p>
                Ein Foto wird zu einem Relief: dunkle Stellen dick, helle dünn. Von hinten beleuchtet erscheint das Bild.
              </p>
              <button type="button" className="btn btn-primary" disabled={loading} onClick={() => fileRef.current?.click()}>
                {loading ? 'Bild wird geladen …' : 'Bild wählen'}
              </button>
            </div>
          )}
        </div>

        <div className="panel">
          <div className="panel-body">
            <Section
              title="Bild"
              aside={
                <button type="button" className="btn btn-small" disabled={loading} onClick={() => fileRef.current?.click()}>
                  {source ? 'Anderes Bild' : 'Bild wählen'}
                </button>
              }
            >
              <input
                ref={fileRef}
                id="litho-file"
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  void openFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              {source ? (
                <p className="hint">
                  {source.name} · {source.originalWidth} × {source.originalHeight} px. Das Bild bleibt auf diesem Gerät; es wird
                  nichts hochgeladen.
                </p>
              ) : (
                <p className="hint">JPG, PNG oder WebP. Kontrastreiche Motive mit klaren Gesichtern oder Formen wirken am besten.</p>
              )}
            </Section>

            <Section title="Größe">
              <div className="grid2">
                <NumField label="Bildbreite" value={params.width} min={L.width[0]} max={L.width[1]} step={5} onChange={(width) => set({ width })} />
                <NumField
                  label="Rahmenbreite"
                  value={params.border}
                  min={L.border[0]}
                  max={L.border[1]}
                  step={0.5}
                  onChange={(border) => set({ border })}
                />
              </div>
              <dl className="facts">
                <div>
                  <dt>Außenmaß</dt>
                  <dd>
                    {fmt(plan.outerW, 1)} × {fmt(plan.outerH, 1)} mm
                  </dd>
                </div>
              </dl>
              <p className="hint">Die Höhe folgt aus dem Seitenverhältnis des Bildes. Prüfe, ob das Außenmaß auf dein Druckbett passt.</p>
            </Section>

            <Section title="Dicke">
              <div className="grid2">
                <NumField
                  label="Hellste Stelle"
                  value={params.minThickness}
                  min={L.minThickness[0]}
                  max={L.minThickness[1]}
                  step={0.1}
                  onChange={(minThickness) => set({ minThickness })}
                />
                <NumField
                  label="Dunkelste Stelle"
                  value={params.maxThickness}
                  min={L.maxThickness[0]}
                  max={L.maxThickness[1]}
                  step={0.1}
                  onChange={(maxThickness) => set({ maxThickness })}
                />
              </div>
              {params.border > 0 && (
                <NumField
                  label="Rahmendicke"
                  value={params.borderThickness}
                  min={L.borderThickness[0]}
                  max={L.borderThickness[1]}
                  step={0.1}
                  onChange={(borderThickness) => set({ borderThickness })}
                />
              )}
              <p className="hint">
                Die dünnste Stelle sollte mindestens zwei Düsenbahnen breit sein (0,8 mm bei 0,4-mm-Düse). Wie dunkel die
                dickste Stelle wirkt, hängt vom Filament ab – das lässt sich nur am Probedruck beurteilen.
              </p>
            </Section>

            <Section title="Tonwerte">
              <Toggle label="Tonwerte spreizen (voller Dickenbereich)" checked={params.autoLevels} onChange={(autoLevels) => set({ autoLevels })} />
              <NumField
                label="Gamma der Mitteltöne"
                value={params.gamma}
                min={L.gamma[0]}
                max={L.gamma[1]}
                step={0.05}
                unit=""
                hint="über 1 heller (dünner), unter 1 dunkler (dicker)"
                onChange={(gamma) => set({ gamma })}
              />
              <Toggle label="Negativ (helle Stellen dick)" checked={params.invert} onChange={(invert) => set({ invert })} />
              <Toggle label="Spiegeln (Ansicht von der glatten Seite)" checked={params.mirror} onChange={(mirror) => set({ mirror })} />
            </Section>

            <Section title="Export für den Slicer">
              <NumField
                label="Rasterweite"
                value={params.pitch}
                min={L.pitch[0]}
                max={L.pitch[1]}
                step={0.05}
                hint="Abstand der Stützpunkte; feiner als die halbe Düsenbreite bringt kaum Details"
                onChange={(pitch) => set({ pitch })}
              />
              <Toggle label="Stehend exportieren (Druckrichtung)" checked={params.upright} onChange={(upright) => set({ upright })} />
              <dl className="facts">
                <div>
                  <dt>Modell (X × Y × Z)</dt>
                  <dd>
                    {params.upright
                      ? `${fmt(plan.outerW, 1)} × ${fmt(previewGrid?.maxT ?? params.maxThickness, 1)} × ${fmt(plan.outerH, 1)} mm`
                      : `${fmt(plan.outerW, 1)} × ${fmt(plan.outerH, 1)} × ${fmt(previewGrid?.maxT ?? params.maxThickness, 1)} mm`}
                  </dd>
                </div>
                <div>
                  <dt>Raster</dt>
                  <dd>
                    {plan.nx} × {plan.ny} Punkte
                  </dd>
                </div>
                <div>
                  <dt>Dreiecke</dt>
                  <dd>{plan.triangles.toLocaleString('de-DE')}</dd>
                </div>
                <div>
                  <dt>Dateigröße</dt>
                  <dd>{fmtBytes(plan.bytes)}</dd>
                </div>
                {volume !== null && (
                  <div>
                    <dt>Material (massiv)</dt>
                    <dd>
                      ca. {fmt(volume, 1)} cm³ · {fmt(volume * PLA_DENSITY, 0)} g PLA
                    </dd>
                  </div>
                )}
              </dl>
              {plan.tooLarge && <p className="warn">Das Netz wäre zu groß. Rasterweite erhöhen oder das Bild kleiner anlegen.</p>}
              {lowRes && !plan.tooLarge && (
                <p className="hint">
                  Das Bild hat weniger Pixel ({source.width}) als das Raster Punkte ({plan.imgCols}). Ein feineres Raster bringt
                  hier keine zusätzlichen Details.
                </p>
              )}
              <div className="export-buttons">
                <button type="button" className="btn btn-primary" disabled={!source || busy || plan.tooLarge} onClick={exportStl}>
                  {busy ? 'STL wird erzeugt …' : 'STL herunterladen'}
                </button>
              </div>
              {!source && <p className="hint">Zuerst ein Bild wählen.</p>}
            </Section>

            <Section title="Druckhinweise">
              <ol className="steps">
                <li>STL im Slicer öffnen. Stehend exportiert steht das Bild bereits hochkant auf der Unterkante.</li>
                <li>Hochkant drucken: So bestimmt die Schichthöhe die Bildauflösung, nicht die Düsenbreite.</li>
                <li>100 % Füllung, damit keine Füllmuster durchscheinen.</li>
                <li>Feine Schichten (etwa 0,08 bis 0,12 mm) und langsam drucken; Rand (Brim) gegen Umkippen.</li>
                <li>Helles, durchscheinendes Filament verwenden – üblich ist weißes PLA.</li>
              </ol>
              <p className="hint">
                Das sind gängige Richtwerte, nicht an einem Drucker geprüft. Die Durchlicht-Vorschau zeigt die
                Helligkeitsverteilung schematisch; sie rechnet kein Filament nach.
              </p>
            </Section>
          </div>
        </div>
      </main>
    </div>
  );
}
