import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { checkWorkspace, compileDesign, compileSeries } from './compile';
import { createDesign } from './model/defaults';
import { WORKSPACES, newId, type Design } from './model/types';
import { historyReducer, initHistory, type History, type HistoryAction } from './state/history';
import { browserStore, deleteDraft, loadCurrent, loadDrafts, saveCurrent, saveDraft, type Draft } from './state/storage';
import { Gallery } from './ui/Gallery';
import { LithoView } from './ui/LithoView';
import { MotifPanel } from './ui/MotifPanel';
import { presetDesign, type Preset } from './templates/presets';
import { DraftsPanel, ExportPanel, FormPanel, FramePanel, SeriesPanel, TextPanel, type Notify } from './ui/panels';
import { Stage } from './ui/Stage';
import { useFonts } from './ui/useFonts';

type Tab = 'form' | 'frame' | 'text' | 'series' | 'export' | 'drafts';

const TABS: { id: Tab; label: string }[] = [
  { id: 'form', label: 'Form' },
  { id: 'frame', label: 'Dekor' },
  { id: 'text', label: 'Text' },
  { id: 'series', label: 'Serie' },
  { id: 'export', label: 'Export' },
  { id: 'drafts', label: 'Entwürfe' },
];

const reducer = historyReducer as (h: History<Design>, a: HistoryAction<Design>) => History<Design>;

export function App() {
  const store = useMemo(() => browserStore(), []);
  const restored = useMemo(() => (store ? loadCurrent(store) : null), [store]);
  const [hist, dispatch] = useReducer(reducer, undefined, () => initHistory(restored ?? createDesign('keychain')));
  const [view, setView] = useState<'gallery' | 'editor' | 'litho'>(restored ? 'editor' : 'gallery');
  const [started, setStarted] = useState(!!restored);
  const [tab, setTab] = useState<Tab>('form');
  const [selection, setSelection] = useState<string | null>(null);
  const [sample, setSample] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>(() => (store ? loadDrafts(store) : []));
  const [notice, setNotice] = useState<{ text: string; kind: 'info' | 'error' } | null>(null);
  const fonts = useFonts();
  const design = hist.present;

  const compiled = useMemo(() => compileDesign(design, fonts.lookup), [design, fonts.lookup]);
  const warning = useMemo(
    () => checkWorkspace(compiled, design.pos, WORKSPACES[design.workspace]).message,
    [compiled, design.pos, design.workspace],
  );

  // Die Serie wird nur berechnet, solange ihr Reiter offen ist.
  const [sheetIndex, setSheetIndex] = useState(0);
  const series = useMemo(
    () => (tab === 'series' ? compileSeries(design, fonts.lookup, WORKSPACES[design.workspace]) : null),
    [tab, design, fonts.lookup],
  );
  const sheet = series ? Math.min(sheetIndex, Math.max(0, series.sheets.length - 1)) : 0;
  const seriesItems = series && series.sheets.length > 0 ? series.sheets[sheet]!.items : null;

  const update = useCallback((next: Design, key?: string) => dispatch({ type: 'commit', next, key }), []);
  const seal = useCallback(() => dispatch({ type: 'seal' }), []);

  const timer = useRef<number | undefined>(undefined);
  const notify = useCallback<Notify>((text, kind = 'info') => {
    setNotice({ text, kind });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(null), 5000);
  }, []);

  // Arbeitsstand automatisch merken (leicht verzögert, damit Ziehen nicht bei jedem Schritt schreibt).
  useEffect(() => {
    if (!store || !started) return;
    const t = window.setTimeout(() => saveCurrent(store, design), 400);
    return () => window.clearTimeout(t);
  }, [store, design, started]);

  // Auswahl verwerfen, wenn Textblock oder Motiv nicht mehr existieren (z. B. nach Rückgängig).
  useEffect(() => {
    if (!selection || selection === 'part') return;
    if (!design.texts.some((t) => t.id === selection) && !design.motifs.some((m) => m.id === selection)) setSelection(null);
  }, [design.texts, design.motifs, selection]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view !== 'editor') return;
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        if (typing && (el as HTMLInputElement).type !== 'checkbox') return; // Browser-Undo im Textfeld
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        if (typing) return;
        e.preventDefault();
        dispatch({ type: 'redo' });
        return;
      }
      if (typing || !selection || tab === 'series') return;
      const step = e.shiftKey ? 5 : 0.5;
      const dir: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const d = dir[e.key];
      if (!d) return;
      e.preventDefault();
      if (selection === 'part') {
        update({ ...design, pos: { x: design.pos.x + d[0], y: design.pos.y + d[1] } }, 'nudge:part');
      } else {
        const r1 = (v: number) => Math.round(v * 10) / 10;
        update(
          {
            ...design,
            texts: design.texts.map((t) => (t.id === selection ? { ...t, x: r1(t.x + d[0]), y: r1(t.y + d[1]) } : t)),
            motifs: design.motifs.map((m) => (m.id === selection ? { ...m, x: r1(m.x + d[0]), y: r1(m.y + d[1]) } : m)),
          },
          `nudge:${selection}`,
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, selection, design, update, tab]);

  const open = (d: Design) => {
    dispatch({ type: 'reset', present: d });
    setSelection(null);
    setStarted(true);
    setView('editor');
  };

  const pickPreset = (preset: Preset, text: string) => {
    open(presetDesign(preset, text));
    setTab('form');
  };

  const selectTab = (t: Tab) => {
    setTab(t);
    const isText = design.texts.some((x) => x.id === selection);
    const isMotif = design.motifs.some((m) => m.id === selection);
    if (t === 'text' && !isText) setSelection(design.texts[0]?.id ?? null);
    if (t === 'frame' && !isMotif && design.motifs.length > 0) setSelection(design.motifs[0]!.id);
  };

  const onSelect = (id: string | null) => {
    setSelection(id);
    if (!id || id === 'part') return;
    setTab(design.motifs.some((m) => m.id === id) ? 'frame' : 'text');
  };

  const saveAsDraft = () => {
    if (!store) return notify('Dieser Browser erlaubt kein Speichern (localStorage gesperrt).', 'error');
    const res = saveDraft(store, design);
    setDrafts(res.drafts);
    notify(res.ok ? `Entwurf „${design.name}“ gespeichert.` : 'Speichern fehlgeschlagen – der Browser-Speicher ist voll.', res.ok ? 'info' : 'error');
  };

  const toast = notice && (
    <div className={`toast toast-${notice.kind}`} role="status">
      {notice.text}
    </div>
  );

  if (view === 'litho') {
    return (
      <>
        <LithoView notify={notify} onBack={() => setView('gallery')} />
        {toast}
      </>
    );
  }

  if (view === 'gallery') {
    return (
      <div className="app app-gallery">
        <header className="topbar">
          <h1>
            <span className="logo" aria-hidden="true" />
            LaserStudio
          </h1>
          <span className="topbar-sub">für xTool M2</span>
        </header>
        <Gallery
          fonts={fonts.lookup}
          fontCount={fonts.list.length}
          sample={sample}
          onSample={setSample}
          onPick={pickPreset}
          onClose={started ? () => setView('editor') : undefined}
          onLitho={() => setView('litho')}
        />
        {toast}
      </div>
    );
  }

  return (
    <div className="app app-editor">
      <header className="topbar">
        <h1>
          <span className="logo" aria-hidden="true" />
          LaserStudio
        </h1>
        <div className="topbar-actions">
          <button type="button" className="btn btn-icon" disabled={hist.past.length === 0} onClick={() => dispatch({ type: 'undo' })} aria-label="Rückgängig" title="Rückgängig (Strg+Z)">
            ↶
          </button>
          <button type="button" className="btn btn-icon" disabled={hist.future.length === 0} onClick={() => dispatch({ type: 'redo' })} aria-label="Wiederholen" title="Wiederholen (Strg+Umschalt+Z)">
            ↷
          </button>
          <button type="button" className="btn" onClick={() => setView('gallery')}>
            Vorlagen
          </button>
          <button type="button" className="btn btn-primary" onClick={() => selectTab('export')}>
            Export
          </button>
        </div>
      </header>

      <main className="workspace">
        <Stage
          design={design}
          compiled={compiled}
          selection={selection}
          warning={warning}
          series={seriesItems}
          onSelect={onSelect}
          onChange={update}
          onDragEnd={seal}
        />
        <div className="panel">
          <nav className="tabs" role="tablist" aria-label="Bereiche">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-active' : ''} onClick={() => selectTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="panel-body" role="tabpanel">
            {tab === 'form' && <FormPanel design={design} compiled={compiled} update={update} onGallery={() => setView('gallery')} />}
            {tab === 'frame' && (
              <>
                <MotifPanel design={design} compiled={compiled} update={update} selection={selection} onSelect={setSelection} />
                <FramePanel design={design} compiled={compiled} update={update} />
              </>
            )}
            {tab === 'text' && (
              <TextPanel design={design} compiled={compiled} update={update} fonts={fonts} selection={selection} onSelect={setSelection} notify={notify} />
            )}
            {tab === 'series' && series && (
              <SeriesPanel design={design} update={update} layout={series} sheetIndex={sheet} onSheet={setSheetIndex} notify={notify} />
            )}
            {tab === 'export' && <ExportPanel design={design} compiled={compiled} warning={warning} notify={notify} />}
            {tab === 'drafts' && (
              <DraftsPanel
                design={design}
                drafts={drafts}
                fonts={fonts}
                onSave={saveAsDraft}
                onLoad={(d) => {
                  open(d.design);
                  notify(`Entwurf „${d.name}“ geöffnet.`);
                }}
                onDuplicate={(d) => {
                  if (!store) return;
                  const copy: Design = { ...structuredClone(d.design), id: newId('design'), name: `${d.name} (Kopie)`.slice(0, 80) };
                  setDrafts(saveDraft(store, copy).drafts);
                }}
                onDelete={(d) => {
                  if (store && window.confirm(`Entwurf „${d.name}“ endgültig löschen?`)) setDrafts(deleteDraft(store, d.id));
                }}
              />
            )}
          </div>
        </div>
      </main>

      {toast}
    </div>
  );
}
