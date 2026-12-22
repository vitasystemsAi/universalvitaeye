'use client';

import { Check, PenLine, RefreshCw, Square, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Input } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { isLocalCamera, type Camera, type DetectionZone } from '@/lib/types';

type Point = [number, number];
type Picture = { src: string; width: number; height: number };
type Drag = { zone: number; vertex: number } | { zone: number; from: Point; original: Point[] };

const MAX_ZONES = 8;
const MAX_POINTS = 32;
const CLOSE_DISTANCE = 0.025;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(clamp(v) * 10000) / 10000;

/** Area of a polygon in 0..1 units. Mirrors the server's minimum so a sliver is caught before saving. */
function area(points: Point[]) {
  return Math.abs(points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]!;
    return sum + x * ny - nx * y;
  }, 0)) / 2;
}

async function grabLocalFrame(camera: Camera): Promise<Picture> {
  const video = camera.cameraType === 'USB' && camera.streamReference ? { deviceId: { exact: camera.streamReference } } : true;
  const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  try {
    const element = document.createElement('video');
    element.muted = true;
    element.playsInline = true;
    element.srcObject = stream;
    await element.play();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext('2d')?.drawImage(element, 0, 0);
    if (!canvas.width) throw new Error('The camera did not send a picture');
    return { src: canvas.toDataURL('image/jpeg', 0.85), width: canvas.width, height: canvas.height };
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

async function grabServerFrame(camera: Camera): Promise<Picture> {
  const { data } = await api.post<{ image: string; width: number; height: number }>(`/cameras/${camera.id}/snapshot`, {}, { signal: AbortSignal.timeout(50000) });
  return { src: `data:image/jpeg;base64,${data.image}`, width: data.width || 1280, height: data.height || 720 };
}

export function DetectionAreaEditor({ camera, onSaved, onCancel }: { camera: Camera; onSaved: (camera: Camera) => void; onCancel: () => void }) {
  // The live screen shows a browser webcam mirrored; draw on the same view and store unmirrored points.
  const mirror = camera.cameraType === 'BROWSER';
  const toView = useCallback((p: Point): Point => (mirror ? [1 - p[0], p[1]] : p), [mirror]);
  const [zones, setZones] = useState<DetectionZone[]>(() => (camera.detectionZones ?? []).map((zone) => ({ ...zone, points: zone.points.map(toView) })));
  const [draft, setDraft] = useState<Point[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [pictureError, setPictureError] = useState<string | null>(null);
  const [loadingPicture, setLoadingPicture] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);

  const loadPicture = useCallback(async () => {
    setLoadingPicture(true);
    setPictureError(null);
    try {
      if (isLocalCamera(camera.cameraType)) {
        try {
          setPicture(await grabLocalFrame(camera));
          return;
        } catch {
          /* Not the computer this camera is plugged into; try the server's latest picture. */
        }
      }
      setPicture(await grabServerFrame(camera));
    } catch (err) {
      setPictureError(errorMessage(err));
    } finally {
      setLoadingPicture(false);
    }
  }, [camera]);

  useEffect(() => void loadPicture(), [loadPicture]);

  const width = picture?.width ?? 1280;
  const height = picture?.height ?? 720;

  function pointFrom(event: { clientX: number; clientY: number }): Point {
    const rect = svgRef.current!.getBoundingClientRect();
    return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)];
  }

  function finishDraft(points = draft) {
    if (!points || points.length < 3) return;
    if (area(points) < 0.002) {
      setSaveError('That area is too small to hold a face. Draw a larger shape.');
      return;
    }
    setZones((current) => [...current, { name: `Area ${current.length + 1}`, points }]);
    setSelected(zones.length);
    setDraft(null);
    setSaveError(null);
  }

  function onCanvasDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (!draft) {
      setSelected(null);
      return;
    }
    const p = pointFrom(event);
    const first = draft[0];
    if (first && draft.length >= 3 && Math.hypot(p[0] - first[0], p[1] - first[1]) < CLOSE_DISTANCE) {
      finishDraft();
      return;
    }
    if (draft.length < MAX_POINTS) setDraft([...draft, p]);
  }

  function startDrag(event: ReactPointerEvent, next: Drag) {
    if (draft) return;
    event.stopPropagation();
    svgRef.current?.setPointerCapture(event.pointerId);
    drag.current = next;
    setSelected(next.zone);
  }

  function onMove(event: ReactPointerEvent<SVGSVGElement>) {
    const active = drag.current;
    if (!active) return;
    const p = pointFrom(event);
    setZones((current) => current.map((zone, index) => {
      if (index !== active.zone) return zone;
      if ('vertex' in active) return { ...zone, points: zone.points.map((q, i) => (i === active.vertex ? p : q)) };
      const xs = active.original.map((q) => q[0]);
      const ys = active.original.map((q) => q[1]);
      const dx = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), p[0] - active.from[0]));
      const dy = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), p[1] - active.from[1]));
      return { ...zone, points: active.original.map(([x, y]) => [x + dx, y + dy] as Point) };
    }));
  }

  function endDrag(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    svgRef.current?.releasePointerCapture(event.pointerId);
    drag.current = null;
  }

  function addRectangle() {
    setZones((current) => [...current, { name: `Area ${current.length + 1}`, points: [[0.2, 0.15], [0.8, 0.15], [0.8, 0.9], [0.2, 0.9]] }]);
    setSelected(zones.length);
  }

  function removeZone(index: number) {
    setZones((current) => current.filter((_, i) => i !== index));
    setSelected(null);
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const detectionZones = zones.length
        ? zones.map((zone) => ({ name: zone.name.trim() || 'Area', points: zone.points.map((p) => toView(p).map(round) as Point) }))
        : null;
      const { data } = await api.patch<Camera>(`/cameras/${camera.id}`, { detectionZones });
      onSaved(data);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const scale = (p: Point) => `${p[0] * width},${p[1] * height}`;
  const handle = Math.max(6, width / 110);
  const full = zones.length === 0;

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-300">
        Faces are detected only when the centre of the face is inside an area. Draw around the door, gate or counter where people face the camera, and leave out posters, TV screens, mirrors, plants and glass. With no area, the whole picture is used.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {draft ? (
          <>
            <Button size="sm" icon={<Check className="h-3.5 w-3.5" />} disabled={draft.length < 3} onClick={() => finishDraft()}>Finish area</Button>
            <Button size="sm" variant="secondary" icon={<Undo2 className="h-3.5 w-3.5" />} disabled={!draft.length} onClick={() => setDraft(draft.slice(0, -1))}>Undo point</Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel drawing</Button>
            <span className="text-xs text-ink-400">Click to place corners. Click the first corner or Finish to close the shape.</span>
          </>
        ) : (
          <>
            <Button size="sm" icon={<PenLine className="h-3.5 w-3.5" />} disabled={zones.length >= MAX_ZONES || !picture} onClick={() => { setDraft([]); setSelected(null); }}>Draw area</Button>
            <Button size="sm" variant="secondary" icon={<Square className="h-3.5 w-3.5" />} disabled={zones.length >= MAX_ZONES || !picture} onClick={addRectangle}>Add rectangle</Button>
            <Button size="sm" variant="ghost" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={loadingPicture} onClick={() => void loadPicture()}>Refresh picture</Button>
            {!full && <Button size="sm" variant="ghost" className="ml-auto text-red-300" onClick={() => { setZones([]); setSelected(null); }}>Use whole picture</Button>}
          </>
        )}
      </div>

      <div className="relative overflow-hidden rounded-xl border border-ink-700 bg-black" style={{ aspectRatio: `${width} / ${height}` }}>
        {picture ? (
          <img src={picture.src} alt={`${camera.cameraName} picture`} className={`absolute inset-0 h-full w-full select-none object-fill ${mirror ? 'scale-x-[-1]' : ''}`} draggable={false} />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-ink-400">
            {loadingPicture ? 'Getting a picture from the camera…' : (pictureError ?? 'No picture yet')}
          </div>
        )}
        {picture && (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            className={`absolute inset-0 h-full w-full touch-none ${draft ? 'cursor-crosshair' : ''}`}
            onPointerDown={onCanvasDown}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={() => finishDraft()}
          >
            {!full && (
              <>
                <defs>
                  <mask id={`outside-${camera.id}`}>
                    <rect width={width} height={height} fill="white" />
                    {zones.map((zone, i) => <polygon key={i} points={zone.points.map(scale).join(' ')} fill="black" />)}
                  </mask>
                </defs>
                <rect width={width} height={height} fill="#05080f" opacity="0.55" mask={`url(#outside-${camera.id})`} pointerEvents="none" />
              </>
            )}
            {zones.map((zone, i) => {
              const on = selected === i;
              const [lx, ly] = zone.points.reduce(([ax, ay], [x, y]) => [ax + x / zone.points.length, ay + y / zone.points.length], [0, 0]);
              return (
                <g key={i}>
                  <polygon
                    points={zone.points.map(scale).join(' ')}
                    fill={on ? 'rgba(56,189,248,0.18)' : 'rgba(56,189,248,0.08)'}
                    stroke={on ? '#38bdf8' : '#7dd3fc'}
                    strokeWidth={on ? 3 : 2}
                    vectorEffect="non-scaling-stroke"
                    className={draft ? '' : 'cursor-move'}
                    onPointerDown={(event) => startDrag(event, { zone: i, from: pointFrom(event), original: zone.points })}
                  />
                  <text x={lx * width} y={ly * height} textAnchor="middle" fontSize={Math.max(14, width / 60)} fill="#e0f2fe" fontWeight="600" pointerEvents="none" style={{ paintOrder: 'stroke', stroke: '#05080f', strokeWidth: 3 }}>
                    {zone.name}
                  </text>
                  {on && !draft && zone.points.map((p, v) => (
                    <circle key={v} cx={p[0] * width} cy={p[1] * height} r={handle} fill="#0ea5e9" stroke="white" strokeWidth={2} vectorEffect="non-scaling-stroke" className="cursor-grab" onPointerDown={(event) => startDrag(event, { zone: i, vertex: v })} />
                  ))}
                </g>
              );
            })}
            {draft && draft.length > 0 && (
              <g pointerEvents="none">
                <polyline points={draft.map(scale).join(' ')} fill="rgba(250,204,21,0.12)" stroke="#facc15" strokeWidth={2} strokeDasharray="8 6" vectorEffect="non-scaling-stroke" />
                {draft.map((p, v) => <circle key={v} cx={p[0] * width} cy={p[1] * height} r={v === 0 ? handle * 1.4 : handle} fill={v === 0 ? '#facc15' : '#fde68a'} />)}
              </g>
            )}
          </svg>
        )}
      </div>

      {zones.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {zones.map((zone, i) => (
            <div key={i} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ring-1 ${selected === i ? 'ring-sky-500/60' : 'ring-ink-700'}`}>
              <Input
                value={zone.name}
                maxLength={60}
                aria-label={`Name of area ${i + 1}`}
                onFocus={() => setSelected(i)}
                onChange={(event) => setZones((current) => current.map((z, j) => (j === i ? { ...z, name: event.target.value } : z)))}
              />
              <Button size="sm" variant="ghost" aria-label={`Delete ${zone.name}`} icon={<Trash2 className="h-4 w-4 text-red-300" />} onClick={() => removeZone(i)} />
            </div>
          ))}
        </div>
      )}

      {pictureError && picture === null && !loadingPicture && (
        <p className="text-xs text-amber-300">You can still remove the saved areas, or refresh once the camera is reachable.</p>
      )}
      {saveError && <p className="text-sm text-red-300">{saveError}</p>}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-ink-400">{full ? 'Detecting in the whole picture' : `${zones.length} area${zones.length === 1 ? '' : 's'} · faces outside are ignored`}</span>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button loading={saving} disabled={Boolean(draft)} onClick={() => void save()}>Save detection area</Button>
      </div>
    </div>
  );
}
