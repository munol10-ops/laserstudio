import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { MAX_MOTIF_SIZE, MAX_TEXT_SIZE, MIN_MOTIF_SIZE, MIN_TEXT_SIZE, type Compiled, type SeriesItem } from '../compile';
import type { BBox } from '../geo/path';
import { adaptLayout } from '../model/layout';
import { WORKSPACES, type Design } from '../model/types';
import { getTemplate } from '../templates';
import { fmt } from './controls';
import { PartArt } from './PartArt';

interface StageProps {
  design: Design;
  compiled: Compiled;
  /** 'part', die ID eines Textblocks oder Motivs, oder null. */
  selection: string | null;
  warning: string | null;
  /** Serienvorschau: Teile eines Bogens statt des einzelnen, bearbeitbaren Teils. */
  series?: SeriesItem[] | null;
  onSelect(id: string | null): void;
  /** Änderung während eines Ziehvorgangs; gleicher Schlüssel = ein Undo-Schritt. */
  onChange(next: Design, key: string): void;
  onDragEnd(): void;
}

interface ViewBox {
  x: number;
  y: number;
  /** Sichtbare Breite in mm. */
  w: number;
}

type DragKind = 'pan' | 'move-part' | 'move-text' | 'move-motif' | 'scale' | 'rotate';

interface Drag {
  kind: DragKind;
  pointerId: number;
  key: string;
  startClient: { x: number; y: number };
  startMm: { x: number; y: number };
  startVb: ViewBox;
  design: Design;
  compiled: Compiled;
  target: string | null;
  active: boolean;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
let dragCounter = 0;

/**
 * Winkel in Grad auf (−180, 180] bringen und in der Nähe von Vielfachen von 45° einrasten,
 * damit sich gerade und diagonale Lagen beim Ziehen leicht treffen lassen.
 */
export function snapAngle(deg: number, catchDeg = 4): number {
  let a = Math.round(deg) % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  const near = Math.round(a / 45) * 45;
  if (Math.abs(a - near) <= catchDeg) a = near;
  if (a === -180) a = 180;
  return a === 0 ? 0 : a;
}

/** Skaliert das Teil samt Texten und Motiven um den Faktor f um seine Mitte. */
export function scalePart(design: Design, f: number): Design {
  const def = getTemplate(design.templateId);
  const before = def.size(def.normalize(design.part));
  const scaled = { ...design.part };
  for (const field of def.fields) scaled[field.key] = round1(design.part[field.key] * f);
  const part = def.normalize(scaled);
  const after = def.size(part);
  // Wirksamer Faktor nach dem Begrenzen auf die erlaubten Maße.
  const k = before.h > 0 ? after.h / before.h : 1;
  const adapted = adaptLayout(design, part);
  return {
    ...adapted,
    pos: {
      x: round1(design.pos.x + (before.w - after.w) / 2),
      y: round1(design.pos.y + (before.h - after.h) / 2),
    },
    texts: adapted.texts.map((t) => ({
      ...t,
      size: t.autoFit ? t.size : Math.max(MIN_TEXT_SIZE, Math.min(MAX_TEXT_SIZE, round1(t.size * k))),
      curveRadius: t.curveRadius > 0 ? round1(t.curveRadius * k) : 0,
    })),
  };
}

export function Stage({ design, compiled, selection, warning, series, onSelect, onChange, onDragEnd }: StageProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [px, setPx] = useState({ w: 0, h: 0 });
  const [vb, setVb] = useState<ViewBox>({ x: 0, y: 0, w: 100 });
  const [snap, setSnap] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; vb: ViewBox; mid: { x: number; y: number } } | null>(null);
  const ws = WORKSPACES[design.workspace];

  const mmPerPx = px.w > 0 ? vb.w / px.w : 1;
  const vbH = px.w > 0 ? (vb.w * px.h) / px.w : vb.w;

  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setPx((p) => (p.w === r.width && p.h === r.height ? p : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitBox = useCallback(
    (box: BBox, margin: number) => {
      if (px.w === 0 || px.h === 0) return;
      const bw = Math.max(1, box.maxX - box.minX);
      const bh = Math.max(1, box.maxY - box.minY);
      const scale = Math.max(bw / px.w, bh / px.h) * (1 + margin);
      const w = px.w * scale;
      const h = px.h * scale;
      setVb({ x: (box.minX + box.maxX) / 2 - w / 2, y: (box.minY + box.maxY) / 2 - h / 2, w });
    },
    [px.w, px.h],
  );

  const designBox = useCallback((): BBox => {
    if (series && series.length > 0) {
      // Ausdehnung aller Teile des Bogens
      return series.reduce<BBox>(
        (b, it) => ({
          minX: Math.min(b.minX, it.x + it.compiled.bbox.minX),
          minY: Math.min(b.minY, it.y + it.compiled.bbox.minY),
          maxX: Math.max(b.maxX, it.x + it.compiled.bbox.maxX),
          maxY: Math.max(b.maxY, it.y + it.compiled.bbox.maxY),
        }),
        { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
      );
    }
    return {
      minX: design.pos.x + compiled.bbox.minX,
      minY: design.pos.y + compiled.bbox.minY,
      maxX: design.pos.x + compiled.bbox.maxX,
      maxY: design.pos.y + compiled.bbox.maxY,
    };
  }, [design.pos.x, design.pos.y, compiled.bbox, series]);

  const inSeries = !!series;
  const fitDesign = useCallback(() => fitBox(designBox(), inSeries ? 0.12 : 0.35), [fitBox, designBox, inSeries]);
  const fitWorkspace = useCallback(
    () => fitBox({ minX: 0, minY: 0, maxX: ws.width, maxY: ws.height }, 0.08),
    [fitBox, ws.width, ws.height],
  );

  // Bei neuem Entwurf, neuer Vorlage und sobald die Bühnengröße bekannt ist, auf das Teil zoomen.
  const fitRef = useRef({ design: fitDesign, workspace: fitWorkspace });
  fitRef.current = { design: fitDesign, workspace: fitWorkspace };
  const ready = px.w > 0 && px.h > 0;
  useEffect(() => {
    if (!ready) return;
    // Die Serienvorschau zeigt die ganze Arbeitsfläche, der Editor das Teil.
    if (inSeries) fitRef.current.workspace();
    else fitRef.current.design();
  }, [design.id, design.templateId, ready, inSeries]);

  const toMm = (clientX: number, clientY: number, view: ViewBox = vb) => {
    const r = svgRef.current!.getBoundingClientRect();
    const s = view.w / r.width;
    return { x: view.x + (clientX - r.left) * s, y: view.y + (clientY - r.top) * s };
  };

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const el = svgRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const fx = clientX === undefined ? 0.5 : (clientX - r.left) / r.width;
    const fy = clientY === undefined ? 0.5 : (clientY - r.top) / r.height;
    setVb((v) => {
      const w = Math.max(8, Math.min(1500, v.w * factor));
      const h0 = (v.w * r.height) / r.width;
      const h1 = (w * r.height) / r.width;
      return { x: v.x + (v.w - w) * fx, y: v.y + (h0 - h1) * fy, w };
    });
  }, []);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = svgRef.current!;
    el.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.current.size === 2) {
      // Zweiter Finger: Ziehen abbrechen, Zoomen beginnen.
      if (drag.current?.active && drag.current.kind !== 'pan') onDragEnd();
      drag.current = null;
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        vb,
        mid: toMm((a.x + b.x) / 2, (a.y + b.y) / 2),
      };
      return;
    }
    if (pointers.current.size > 2) return;

    const hit = inSeries ? null : ((e.target as Element).closest('[data-hit]')?.getAttribute('data-hit') ?? null);
    let kind: DragKind = 'pan';
    let target: string | null = null;
    if (hit === 'rotate') {
      kind = 'rotate';
      target = selection;
    } else if (hit === 'handle') {
      kind = 'scale';
      target = selection;
    } else if (hit === 'part') {
      kind = 'move-part';
      target = 'part';
    } else if (hit?.startsWith('text:')) {
      kind = 'move-text';
      target = hit.slice(5);
    } else if (hit?.startsWith('motif:')) {
      kind = 'move-motif';
      target = hit.slice(6);
    }
    if (kind !== 'pan' && kind !== 'scale' && kind !== 'rotate') onSelect(target);
    drag.current = {
      kind,
      pointerId: e.pointerId,
      key: `drag:${++dragCounter}`,
      startClient: { x: e.clientX, y: e.clientY },
      startMm: toMm(e.clientX, e.clientY),
      startVb: vb,
      design,
      compiled,
      target,
      active: false,
    };
  };

  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const p = pinch.current;
      const r = svgRef.current!.getBoundingClientRect();
      const w = Math.max(8, Math.min(1500, (p.vb.w * p.dist) / (Math.hypot(a.x - b.x, a.y - b.y) || 1)));
      const s = w / r.width;
      setVb({ x: p.mid.x - ((a.x + b.x) / 2 - r.left) * s, y: p.mid.y - ((a.y + b.y) / 2 - r.top) * s, w });
      return;
    }

    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.startClient.x, e.clientY - d.startClient.y) < 4) return;
      d.active = true;
    }
    const s = d.startVb.w / svgRef.current!.getBoundingClientRect().width;
    const dx = (e.clientX - d.startClient.x) * s;
    const dy = (e.clientY - d.startClient.y) * s;

    if (d.kind === 'pan') {
      setVb({ ...d.startVb, x: d.startVb.x - dx, y: d.startVb.y - dy });
      return;
    }
    if (d.kind === 'move-part') {
      onChange({ ...d.design, pos: { x: round1(d.design.pos.x + dx), y: round1(d.design.pos.y + dy) } }, d.key);
      return;
    }
    if (d.kind === 'move-text') {
      const t0 = d.design.texts.find((t) => t.id === d.target);
      if (!t0) return;
      // In der Nähe der Mitte des Textbereichs einrasten (6 Pixel Fangweite).
      const catchMm = 6 * s;
      let x = round1(t0.x + dx);
      let y = round1(t0.y + dy);
      const sx = Math.abs(x) < catchMm;
      const sy = Math.abs(y) < catchMm;
      if (sx) x = 0;
      if (sy) y = 0;
      setSnap({ x: sx, y: sy });
      onChange({ ...d.design, texts: d.design.texts.map((t) => (t.id === t0.id ? { ...t, x, y } : t)) }, d.key);
      return;
    }
    if (d.kind === 'move-motif') {
      const m0 = d.design.motifs.find((m) => m.id === d.target);
      if (!m0) return;
      // In der Nähe der Mitte des Teils einrasten.
      const catchMm = 6 * s;
      let x = round1(m0.x + dx);
      let y = round1(m0.y + dy);
      const sx = Math.abs(x) < catchMm;
      const sy = Math.abs(y) < catchMm;
      if (sx) x = 0;
      if (sy) y = 0;
      setSnap({ x: sx, y: sy });
      onChange({ ...d.design, motifs: d.design.motifs.map((m) => (m.id === m0.id ? { ...m, x, y } : m)) }, d.key);
      return;
    }
    const now = toMm(e.clientX, e.clientY, d.startVb);
    const cm = d.compiled.motifs.find((m) => m.id === d.target);
    if (d.kind === 'rotate') {
      // Drehen: Der Winkel des Zeigers um die Motivmitte wird auf die Ausgangsdrehung addiert.
      const m0 = d.design.motifs.find((m) => m.id === d.target);
      if (!cm || !m0) return;
      const c = { x: d.design.pos.x + cm.center.x, y: d.design.pos.y + cm.center.y };
      const a0 = Math.atan2(d.startMm.y - c.y, d.startMm.x - c.x);
      const a1 = Math.atan2(now.y - c.y, now.x - c.x);
      const rotation = snapAngle(m0.rotation + ((a1 - a0) * 180) / Math.PI);
      onChange({ ...d.design, motifs: d.design.motifs.map((m) => (m.id === m0.id ? { ...m, rotation } : m)) }, d.key);
      return;
    }
    // Skalieren: Abstand des Zeigers zur Mitte des Elements bestimmt den Faktor.
    if (cm) {
      const c = { x: d.design.pos.x + cm.center.x, y: d.design.pos.y + cm.center.y };
      const f = Math.hypot(now.x - c.x, now.y - c.y) / Math.max(0.5, Math.hypot(d.startMm.x - c.x, d.startMm.y - c.y));
      const size = Math.max(MIN_MOTIF_SIZE, Math.min(MAX_MOTIF_SIZE, round1(cm.size * f)));
      onChange({ ...d.design, motifs: d.design.motifs.map((m) => (m.id === cm.id ? { ...m, size } : m)) }, d.key);
      return;
    }
    if (d.target === 'part') {
      const c = { x: d.design.pos.x + d.compiled.size.w / 2, y: d.design.pos.y + d.compiled.size.h / 2 };
      const f = Math.hypot(now.x - c.x, now.y - c.y) / Math.max(0.5, Math.hypot(d.startMm.x - c.x, d.startMm.y - c.y));
      onChange(scalePart(d.design, f), d.key);
    } else {
      const ct = d.compiled.texts.find((t) => t.id === d.target);
      if (!ct) return;
      const c = { x: d.design.pos.x + ct.center.x, y: d.design.pos.y + ct.center.y };
      const f = Math.hypot(now.x - c.x, now.y - c.y) / Math.max(0.5, Math.hypot(d.startMm.x - c.x, d.startMm.y - c.y));
      const size = Math.max(MIN_TEXT_SIZE, Math.min(MAX_TEXT_SIZE, round1(ct.size * f)));
      onChange(
        { ...d.design, texts: d.design.texts.map((t) => (t.id === ct.id ? { ...t, size, autoFit: false } : t)) },
        d.key,
      );
    }
  };

  const onPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current;
    if (d && d.pointerId === e.pointerId) {
      if (!d.active && d.kind === 'pan' && e.type === 'pointerup' && !inSeries) onSelect(null); // Tipp ins Leere
      if (d.active && d.kind !== 'pan') onDragEnd();
      drag.current = null;
      setSnap({ x: false, y: false });
    }
  };

  // Auswahlrahmen in Bühnenkoordinaten
  const selText = inSeries ? undefined : compiled.texts.find((t) => t.id === selection);
  const selMotif = inSeries ? undefined : compiled.motifs.find((m) => m.id === selection);
  const selBox: BBox | null = inSeries
    ? null
    : selection === 'part'
      ? { minX: 0, minY: 0, maxX: compiled.size.w, maxY: compiled.size.h }
      : selText
        ? selText.box
        : selMotif
          ? selMotif.box
          : null;
  const padSel = 4 * mmPerPx;
  const handleR = 5.5 * mmPerPx;
  const fine = mmPerPx < 0.22; // 1-mm-Raster erst ab ~4,5 Pixel pro mm
  const fit = compiled.fit;
  // Gezeigt wird der Bereich, in den der gewählte Text eingepasst wird (Vorlage oder eigenes Textfeld).
  const area = selText?.area ?? fit;

  return (
    <div className="stage">
      <svg
        ref={svgRef}
        className="stage-svg"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vbH}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        role="application"
        aria-label="Vorschau mit Millimeterraster. Elemente antippen und ziehen."
      >
        <defs>
          <pattern id="grid1" width="1" height="1" patternUnits="userSpaceOnUse">
            <path d="M1 0H0V1" fill="none" stroke="var(--grid-fine)" strokeWidth={mmPerPx} />
          </pattern>
          <pattern id="grid10" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M10 0H0V10" fill="none" stroke="var(--grid-major)" strokeWidth={mmPerPx * 1.2} />
          </pattern>
        </defs>
        <rect x={0} y={0} width={ws.width} height={ws.height} fill="var(--bed)" />
        {fine && <rect x={0} y={0} width={ws.width} height={ws.height} fill="url(#grid1)" />}
        <rect x={0} y={0} width={ws.width} height={ws.height} fill="url(#grid10)" />
        <rect
          x={0}
          y={0}
          width={ws.width}
          height={ws.height}
          fill="none"
          stroke={warning && !inSeries ? 'var(--danger)' : 'var(--accent)'}
          strokeWidth={mmPerPx * 1.5}
        />
        <text x={0} y={-5 * mmPerPx} fontSize={11 * mmPerPx} fill="var(--text-dim)" className="stage-label">
          Arbeitsfläche {ws.label}
        </text>

        {series?.map((it, i) => (
          <g key={i} transform={`translate(${it.x} ${it.y})`}>
            <PartArt compiled={it.compiled} sw={1.2 * mmPerPx} />
          </g>
        ))}
        {!inSeries && (
        <g transform={`translate(${design.pos.x} ${design.pos.y})`}>
          <g data-hit="part" className="hit-part">
            <PartArt compiled={compiled} sw={1.4 * mmPerPx} />
          </g>
          {selText && (
            <>
              {area.kind === 'rect' ? (
                <rect
                  x={area.cx - area.rx}
                  y={area.cy - area.ry}
                  width={area.rx * 2}
                  height={area.ry * 2}
                  className="fit-area"
                  strokeWidth={mmPerPx}
                  strokeDasharray={`${3 * mmPerPx} ${3 * mmPerPx}`}
                />
              ) : (
                <ellipse
                  cx={area.cx}
                  cy={area.cy}
                  rx={area.rx}
                  ry={area.ry}
                  className="fit-area"
                  strokeWidth={mmPerPx}
                  strokeDasharray={`${3 * mmPerPx} ${3 * mmPerPx}`}
                />
              )}
              {snap.x && <line x1={fit.cx} x2={fit.cx} y1={0} y2={compiled.size.h} className="snap-line" strokeWidth={mmPerPx} />}
              {snap.y && <line y1={fit.cy} y2={fit.cy} x1={0} x2={compiled.size.w} className="snap-line" strokeWidth={mmPerPx} />}
            </>
          )}
          {selMotif && (
            <>
              {snap.x && <line x1={compiled.size.w / 2} x2={compiled.size.w / 2} y1={0} y2={compiled.size.h} className="snap-line" strokeWidth={mmPerPx} />}
              {snap.y && <line y1={compiled.size.h / 2} y2={compiled.size.h / 2} x1={0} x2={compiled.size.w} className="snap-line" strokeWidth={mmPerPx} />}
            </>
          )}
          {compiled.motifs.map((m) => (
            <rect
              key={m.id}
              data-hit={`motif:${m.id}`}
              className="hit-text"
              x={m.box.minX - padSel}
              y={m.box.minY - padSel}
              width={m.box.maxX - m.box.minX + 2 * padSel}
              height={m.box.maxY - m.box.minY + 2 * padSel}
            />
          ))}
          {compiled.texts.map((t) => (
            <rect
              key={t.id}
              data-hit={`text:${t.id}`}
              className="hit-text"
              x={t.box.minX - padSel}
              y={t.box.minY - padSel}
              width={t.box.maxX - t.box.minX + 2 * padSel}
              height={t.box.maxY - t.box.minY + 2 * padSel}
            />
          ))}
          {selBox && (
            <g>
              <rect
                x={selBox.minX - padSel}
                y={selBox.minY - padSel}
                width={selBox.maxX - selBox.minX + 2 * padSel}
                height={selBox.maxY - selBox.minY + 2 * padSel}
                className="sel-box"
                strokeWidth={1.5 * mmPerPx}
                strokeDasharray={`${5 * mmPerPx} ${4 * mmPerPx}`}
              />
              {(
                [
                  [selBox.minX - padSel, selBox.minY - padSel],
                  [selBox.maxX + padSel, selBox.minY - padSel],
                  [selBox.maxX + padSel, selBox.maxY + padSel],
                  [selBox.minX - padSel, selBox.maxY + padSel],
                ] as const
              ).map(([x, y], i) => (
                <g key={i} data-hit="handle" className="handle">
                  <circle cx={x} cy={y} r={handleR * 3.2} fill="transparent" />
                  <circle cx={x} cy={y} r={handleR} className="handle-dot" strokeWidth={2 * mmPerPx} />
                </g>
              ))}
              {selMotif &&
                (() => {
                  // Drehgriff über der Mitte der Oberkante
                  const x = (selBox.minX + selBox.maxX) / 2;
                  const top = selBox.minY - padSel;
                  const y = top - 26 * mmPerPx;
                  const r = handleR * 1.25;
                  return (
                    <g data-hit="rotate" className="handle-rot">
                      <title>Drehen</title>
                      <line x1={x} y1={top} x2={x} y2={y} className="sel-box" strokeWidth={1.5 * mmPerPx} />
                      <circle cx={x} cy={y} r={handleR * 3.2} fill="transparent" />
                      <circle cx={x} cy={y} r={r} className="handle-dot" strokeWidth={2 * mmPerPx} />
                      <path
                        d={`M${x - r * 0.45} ${y + r * 0.1}A${r * 0.46} ${r * 0.46} 0 1 1 ${x + r * 0.2} ${y + r * 0.42}`}
                        className="handle-rot-icon"
                        strokeWidth={1.4 * mmPerPx}
                      />
                    </g>
                  );
                })()}
            </g>
          )}
          <text
            x={compiled.size.w / 2}
            y={compiled.size.h + 16 * mmPerPx}
            fontSize={11 * mmPerPx}
            textAnchor="middle"
            fill="var(--text-dim)"
            className="stage-label"
          >
            {fmt(compiled.size.w)} × {fmt(compiled.size.h)} mm
          </text>
        </g>
        )}
      </svg>

      <div className="stage-tools">
        <button type="button" onClick={() => zoomAt(1.3)} aria-label="Verkleinern">
          −
        </button>
        <button type="button" onClick={() => zoomAt(1 / 1.3)} aria-label="Vergrößern">
          +
        </button>
        <button type="button" onClick={fitDesign}>
          {inSeries ? 'Serie' : 'Teil'}
        </button>
        <button type="button" onClick={fitWorkspace}>
          Fläche
        </button>
      </div>
      <ul className="legend" aria-label="Farb-Konvention">
        <li>
          <i style={{ background: '#ff2a2a' }} /> Schneiden
        </li>
        <li>
          <i style={{ background: '#1f45ff' }} /> Ritzen
        </li>
        <li>
          <i style={{ background: '#2a1c10', outline: '1px solid #666' }} /> Gravieren
        </li>
      </ul>
      {warning && !inSeries && (
        <p className="stage-warning" role="alert">
          {warning}
        </p>
      )}
    </div>
  );
}
