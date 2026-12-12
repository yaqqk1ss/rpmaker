import { useCallback, useEffect, useRef, useState } from 'react';
import {
  blendPx, Bounds, brush, compositeLayers, floodFill, getPx, linePoints, matchColor, MIN_ZOOM, opaqueBounds, rectPoints, RGBA, scalePixelsFrom, shadePx,
  shiftPixels, useEditor,
} from './store';
import { clonePixels, Pixels, rgbaToHex } from '../../lib/textures';
import { useCollab } from '../../lib/collab';
import { toast } from '../../components/Toast';
import { RemoteCursors } from './CollabUI';
import { useT } from '../../i18n';

interface Props {
  showOriginal: boolean;
  onStrokeEnd(): void;
}

type Corner = 'tl' | 'tr' | 'bl' | 'br';
const HANDLE_GRAB_R = 14;
const SNAP_PX = 8;

let lastBusyToast = 0;

const toImageData = (p: Pixels) => new ImageData(new Uint8ClampedArray(p.data), p.w, p.h);

function snapAxis(raw: number, baseEdges: number[], targets: number[], thresh: number): [number, number | null] {
  let best: { adj: number; target: number } | null = null;
  for (const e of baseEdges) {
    const cur = e + raw;
    for (const target of targets) {
      const adj = target - cur;
      if (Math.abs(adj) <= thresh && (!best || Math.abs(adj) < Math.abs(best.adj))) best = { adj, target };
    }
  }
  return best ? [raw + best.adj, best.target] : [raw, null];
}

export function PixelCanvas({ showOriginal, onStrokeEnd }: Props) {
  const t = useT();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bufRef = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const bufBelowRef = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const bufActiveRef = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const bufAboveRef = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const bufFloatRef = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const selDrag = useRef<{ mode: 'new' | 'move'; sx: number; sy: number; px: number; py: number; ox: number; oy: number; moved: boolean } | null>(null);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [hoverHandle, setHoverHandle] = useState<Corner | null>(null);
  const [panning, setPanning] = useState(false);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const move = useRef<{ x: number; y: number; dx: number; dy: number; guideX: number | null; guideY: number | null } | null>(null);
  const resize = useRef<{ corner: Corner; x: number; y: number; ax: number; ay: number; fx: number; fy: number } | null>(null);
  const stroke = useRef<{ button: number; start: [number, number]; last: [number, number]; shaded: Set<number>; painted: Set<number>; preview: [number, number][] } | null>(null);
  const moveBase = useRef<Pixels | null>(null);
  const moveTotal = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const moveBounds = useRef<Bounds | null>(null);

  const pixels = useEditor((s) => s.pixels);
  const path = useEditor((s) => s.path);
  const original = useEditor((s) => s.original);
  const layers = useEditor((s) => s.layers);
  const activeLayerId = useEditor((s) => s.activeLayerId);
  const moveActive = useEditor((s) => s.moveActive);
  const rev = useEditor((s) => s.rev);
  const zoom = useEditor((s) => s.zoom);
  const grid = useEditor((s) => s.grid);
  const tool = useEditor((s) => s.tool);
  const size = useEditor((s) => s.size);
  const primary = useEditor((s) => s.primary);
  const mirror = useEditor((s) => s.mirror);
  const replaceFrom = useEditor((s) => s.replaceFrom);
  const replaceTol = useEditor((s) => s.replaceTol);
  const selection = useEditor((s) => s.selection);
  const floating = useEditor((s) => s.floating);

  useEffect(() => { if (!moveActive) setHoverHandle(null); }, [moveActive]);
  useEffect(() => { moveBase.current = null; moveTotal.current = { dx: 0, dy: 0 }; }, [moveActive, activeLayerId]);

  useEffect(() => {
    if (!pixels || !wrapRef.current) return;
    const { clientWidth: cw, clientHeight: ch } = wrapRef.current;
    const raw = Math.min((cw - 80) / pixels.w, (ch - 80) / pixels.h);
    const fit = raw >= 1 ? Math.floor(raw) : raw;
    useEditor.getState().set({ zoom: Math.max(MIN_ZOOM, Math.min(fit, 48)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixels?.w, pixels?.h, path]);

  const prepareLayerSplit = useCallback(() => {
    const { layers: ls, activeLayerId, pixels: p } = useEditor.getState();
    if (!p) return;
    const w = p.w, h = p.h;
    const belowC = bufBelowRef.current, activeC = bufActiveRef.current, aboveC = bufAboveRef.current;
    belowC.width = w; belowC.height = h;
    activeC.width = w; activeC.height = h;
    aboveC.width = w; aboveC.height = h;
    const belowCtx = belowC.getContext('2d')!, activeCtx = activeC.getContext('2d')!, aboveCtx = aboveC.getContext('2d')!;
    belowCtx.clearRect(0, 0, w, h);
    aboveCtx.clearRect(0, 0, w, h);
    if (ls.length > 1) {
      const idx = ls.findIndex((l) => l.id === activeLayerId);
      const below = ls.slice(0, Math.max(idx, 0)).filter((l) => l.visible);
      const above = ls.slice(idx + 1).filter((l) => l.visible);
      if (below.length) belowCtx.putImageData(toImageData(compositeLayers(below)), 0, 0);
      if (above.length) aboveCtx.putImageData(toImageData(compositeLayers(above)), 0, 0);
    }
    activeCtx.putImageData(toImageData(p), 0, 0);
  }, []);

  const render = useCallback(() => {
    const c = canvasRef.current;
    const buf = bufRef.current;
    const mv = move.current;
    const rs = resize.current;
    const dragging = mv || rs;

    let w: number, h: number;
    if (!dragging) {
      const src = showOriginal && original ? original : layers.length > 1 ? compositeLayers(layers) : pixels;
      if (!src) return;
      buf.width = src.w; buf.height = src.h;
      buf.getContext('2d')!.putImageData(toImageData(src), 0, 0);
      w = buf.width; h = buf.height;
    } else {
      w = bufActiveRef.current.width; h = bufActiveRef.current.height;
    }
    if (!c || !w) return;

    c.width = w * zoom; c.height = h * zoom;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, c.width, c.height);

    if (!dragging) {
      ctx.drawImage(buf, 0, 0, c.width, c.height);
    } else {
      ctx.drawImage(bufBelowRef.current, 0, 0, c.width, c.height);
      if (mv) {
        ctx.drawImage(bufActiveRef.current, mv.dx * zoom, mv.dy * zoom, c.width, c.height);
      } else if (rs) {
        const dx = (rs.ax * (1 - rs.fx)) * zoom, dy = (rs.ay * (1 - rs.fy)) * zoom;
        ctx.drawImage(bufActiveRef.current, dx, dy, c.width * rs.fx, c.height * rs.fy);
      }
      ctx.drawImage(bufAboveRef.current, 0, 0, c.width, c.height);
    }

    if (mv && (mv.guideX != null || mv.guideY != null)) {
      ctx.strokeStyle = '#ff5fc1';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      if (mv.guideX != null) { ctx.beginPath(); ctx.moveTo(mv.guideX * zoom + 0.5, 0); ctx.lineTo(mv.guideX * zoom + 0.5, c.height); ctx.stroke(); }
      if (mv.guideY != null) { ctx.beginPath(); ctx.moveTo(0, mv.guideY * zoom + 0.5); ctx.lineTo(c.width, mv.guideY * zoom + 0.5); ctx.stroke(); }
      ctx.setLineDash([]);
    }

    if (moveActive && !showOriginal) {
      const corners: [Corner, number, number][] = [['tl', 0, 0], ['tr', c.width, 0], ['bl', 0, c.height], ['br', c.width, c.height]];
      for (const [cr, hx, hy] of corners) {
        ctx.fillStyle = hoverHandle === cr || rs?.corner === cr ? '#5b7cff' : '#fff';
        ctx.strokeStyle = '#1a1a1a';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(hx, hy, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    if (floating && !dragging && !showOriginal) {
      const fc = bufFloatRef.current;
      fc.width = floating.buf.w; fc.height = floating.buf.h;
      fc.getContext('2d')!.putImageData(toImageData(floating.buf), 0, 0);
      ctx.drawImage(fc, floating.x * zoom, floating.y * zoom, floating.buf.w * zoom, floating.buf.h * zoom);
    }

    const st = stroke.current;
    if (st?.preview.length) {
      ctx.fillStyle = st.button === 2 ? 'rgba(255,255,255,0.5)' : `rgba(${primary[0]},${primary[1]},${primary[2]},${Math.max(0.35, primary[3] / 255)})`;
      for (const [x, y] of st.preview) ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
    }

    if (grid && zoom >= 6) {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < w; x++) { ctx.moveTo(x * zoom + 0.5, 0); ctx.lineTo(x * zoom + 0.5, c.height); }
      for (let y = 1; y < h; y++) { ctx.moveTo(0, y * zoom + 0.5); ctx.lineTo(c.width, y * zoom + 0.5); }
      ctx.stroke();
      if (w >= 16) {
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        for (let x = 8; x < w; x += 8) { ctx.moveTo(x * zoom + 0.5, 0); ctx.lineTo(x * zoom + 0.5, c.height); }
        for (let y = 8; y < h; y += 8) { ctx.moveTo(0, y * zoom + 0.5); ctx.lineTo(c.width, y * zoom + 0.5); }
        ctx.stroke();
      }
    }

    if (mirror) {
      ctx.strokeStyle = 'rgba(91,124,255,0.8)';
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(c.width / 2, 0); ctx.lineTo(c.width / 2, c.height); ctx.stroke();
      ctx.setLineDash([]);
    }

    if (selection && !dragging && !showOriginal) {
      const sx = selection.x * zoom + 0.5, sy = selection.y * zoom + 0.5, sw = selection.w * zoom - 1, sh = selection.h * zoom - 1;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.strokeStyle = '#000';
      ctx.lineDashOffset = 5;
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.lineDashOffset = 0;
      ctx.setLineDash([]);
    }

    if (tool === 'replace' && replaceFrom && pixels && !dragging && !showOriginal) {
      const hits = matchColor(pixels, replaceFrom, replaceTol);
      ctx.fillStyle = 'rgba(255,95,193,0.42)';
      ctx.strokeStyle = '#ff5fc1';
      ctx.lineWidth = 1;
      for (const i of hits) {
        const x = (i % pixels.w) * zoom, y = Math.floor(i / pixels.w) * zoom;
        ctx.fillRect(x, y, zoom, zoom);
        if (zoom >= 8) ctx.strokeRect(x + 0.5, y + 0.5, zoom - 1, zoom - 1);
      }
    }

    if (hover && !showOriginal && tool !== 'select') {
      const pts = tool === 'fill' || tool === 'picker' || tool === 'replace' ? [hover] : brush(hover[0], hover[1], tool === 'line' || tool === 'rect' ? 1 : size);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      for (const [x, y] of pts) ctx.strokeRect(x * zoom + 1, y * zoom + 1, zoom - 2, zoom - 2);
    }
  }, [pixels, original, layers, showOriginal, zoom, grid, hover, tool, size, primary, mirror, moveActive, hoverHandle, replaceFrom, replaceTol, selection, floating]);

  useEffect(render, [render, rev]);

  const toCell = (e: React.PointerEvent): [number, number] => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [Math.floor((e.clientX - r.left) / (r.width / pixels!.w)), Math.floor((e.clientY - r.top) / (r.height / pixels!.h))];
  };

  const withMirror = (pts: [number, number][]) =>
    mirror && pixels ? pts.concat(pts.map(([x, y]) => [pixels.w - 1 - x, y] as [number, number])) : pts;

  const paint = (pts: [number, number][], button: number) => {
    const st = useEditor.getState();
    const p = st.pixels!;
    const color: RGBA = st.tool === 'eraser' ? [0, 0, 0, 0] : button === 2 ? st.secondary : st.primary;
    const painted = stroke.current!.painted;
    for (const [x, y] of withMirror(pts)) {
      if (x < 0 || y < 0 || x >= p.w || y >= p.h) continue;
      const k = y * p.w + x;
      if (painted.has(k)) continue;
      painted.add(k);
      blendPx(p, x, y, color);
    }
  };

  const shade = (pts: [number, number][], button: number) => {
    const p = useEditor.getState().pixels!;
    for (const [x, y] of withMirror(pts)) {
      const k = y * p.w + x;
      if (stroke.current!.shaded.has(k)) continue;
      stroke.current!.shaded.add(k);
      shadePx(p, x, y, button === 2 ? -0.12 : 0.12);
    }
  };

  function pick(x: number, y: number, button: number) {
    const st = useEditor.getState();
    if (!st.pixels || x < 0 || y < 0 || x >= st.pixels.w || y >= st.pixels.h) return;
    const c = getPx(st.pixels, x, y);
    st.set(button === 2 ? { secondary: c } : { primary: c });
    if (c[3]) st.pushRecent(rgbaToHex(c[0], c[1], c[2]));
  }

  function beginPan(e: React.PointerEvent) {
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    const wrap = wrapRef.current!;
    pan.current = { x: e.clientX, y: e.clientY, left: wrap.scrollLeft, top: wrap.scrollTop };
    setPanning(true);
  }
  function doPan(e: React.PointerEvent) {
    const wrap = wrapRef.current;
    if (!wrap || !pan.current) return;
    wrap.scrollLeft = pan.current.left - (e.clientX - pan.current.x);
    wrap.scrollTop = pan.current.top - (e.clientY - pan.current.y);
  }
  function endPan() {
    if (!pan.current) return;
    pan.current = null;
    setPanning(false);
  }

  function beginMove(e: React.PointerEvent) {
    const p = useEditor.getState().pixels;
    if (!p) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    useEditor.getState().snapshot();
    if (!moveBase.current) { moveBase.current = clonePixels(p); moveTotal.current = { dx: 0, dy: 0 }; }
    moveBounds.current = opaqueBounds(p);
    prepareLayerSplit();
    move.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, guideX: null, guideY: null };
  }
  function doMove(e: React.PointerEvent) {
    const mv = move.current;
    if (!mv) return;
    let dx = Math.round((e.clientX - mv.x) / zoom);
    let dy = Math.round((e.clientY - mv.y) / zoom);
    let guideX: number | null = null, guideY: number | null = null;
    const p = useEditor.getState().pixels;
    const b = moveBounds.current;
    if (p && b && !e.altKey) {
      const thresh = Math.max(1, SNAP_PX / zoom);
      [dx, guideX] = snapAxis(dx, [b.x0, b.x1, (b.x0 + b.x1) / 2], [0, p.w, p.w / 2], thresh);
      [dy, guideY] = snapAxis(dy, [b.y0, b.y1, (b.y0 + b.y1) / 2], [0, p.h, p.h / 2], thresh);
    }
    mv.dx = dx; mv.dy = dy; mv.guideX = guideX; mv.guideY = guideY;
    render();
  }
  function endMove() {
    const mv = move.current;
    if (!mv) return;
    move.current = null;
    if (!mv.dx && !mv.dy) { render(); return; }
    moveTotal.current.dx += mv.dx;
    moveTotal.current.dy += mv.dy;
    const p = useEditor.getState().pixels!;
    p.data.set(shiftPixels(moveBase.current!, moveTotal.current.dx, moveTotal.current.dy).data);
    useEditor.getState().touch();
    onStrokeEnd();
  }

  function handleAt(e: React.PointerEvent): Corner | null {
    if (!moveActive || !canvasRef.current) return null;
    const r = canvasRef.current.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const corners: [Corner, number, number][] = [['tl', 0, 0], ['tr', r.width, 0], ['bl', 0, r.height], ['br', r.width, r.height]];
    for (const [c, hx, hy] of corners) if (Math.hypot(px - hx, py - hy) <= HANDLE_GRAB_R) return c;
    return null;
  }
  function beginResize(e: React.PointerEvent, corner: Corner) {
    const p = useEditor.getState().pixels;
    if (!p) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    useEditor.getState().snapshot();
    prepareLayerSplit();
    const ax = corner === 'tl' || corner === 'bl' ? p.w : 0;
    const ay = corner === 'tl' || corner === 'tr' ? p.h : 0;
    resize.current = { corner, x: e.clientX, y: e.clientY, ax, ay, fx: 1, fy: 1 };
  }
  function doResize(e: React.PointerEvent) {
    const rs = resize.current;
    const p = useEditor.getState().pixels;
    if (!rs || !p) return;
    const cornerX = rs.corner === 'tl' || rs.corner === 'bl' ? 0 : p.w;
    const cornerY = rs.corner === 'tl' || rs.corner === 'tr' ? 0 : p.h;
    const spanX = cornerX - rs.ax, spanY = cornerY - rs.ay;
    const newSpanX = cornerX + (e.clientX - rs.x) / zoom - rs.ax;
    const newSpanY = cornerY + (e.clientY - rs.y) / zoom - rs.ay;
    const MIN_F = 0.05, MAX_F = 8;
    let fx = spanX === 0 ? 1 : Math.max(MIN_F, Math.min(MAX_F, newSpanX / spanX));
    let fy = spanY === 0 ? 1 : Math.max(MIN_F, Math.min(MAX_F, newSpanY / spanY));
    if (e.shiftKey) { const f = Math.max(fx, fy); fx = f; fy = f; }
    rs.fx = fx; rs.fy = fy;
    render();
  }
  function endResize() {
    const rs = resize.current;
    if (!rs) return;
    resize.current = null;
    if (rs.fx === 1 && rs.fy === 1) { render(); return; }
    const p = useEditor.getState().pixels!;
    p.data.set(scalePixelsFrom(p, rs.fx, rs.fy, rs.ax, rs.ay).data);
    useEditor.getState().touch();
    onStrokeEnd();
  }

  useEffect(() => {
    const onBlur = () => {
      if (!move.current && !resize.current) return;
      move.current = null;
      resize.current = null;
      render();
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function blocked(): boolean {
    const cur = useEditor.getState().path;
    if (!cur || useCollab.getState().gate(cur)) return false;
    const now = Date.now();
    if (now - lastBusyToast > 1500) {
      lastBusyToast = now;
      const c = useCollab.getState();
      const l = c.locks[cur];
      toast(l ? t('collab.busy', { name: c.members[l.by]?.name ?? '' }) : t('collab.offline'), 'info');
    }
    return true;
  }

  function onDown(e: React.PointerEvent) {
    if (!pixels) return;
    if (e.button === 1) { beginPan(e); return; }
    if (moveActive) {
      if (blocked()) return;
      const h = handleAt(e);
      if (h) beginResize(e, h); else beginMove(e);
      return;
    }
    if (showOriginal) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    const [x, y] = toCell(e);
    const st = useEditor.getState();
    const button = e.button === 2 ? 2 : 0;
    const activeTool = e.altKey ? 'picker' : st.tool;

    if (activeTool === 'picker') { pick(x, y, button); return; }
    if (activeTool === 'select') {
      const fl = st.floating;
      const rect = fl ? { x: fl.x, y: fl.y, w: fl.buf.w, h: fl.buf.h } : st.selection;
      if (rect && x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h) {
        if (!fl && blocked()) return;
        if (!fl) st.liftSelection(e.ctrlKey || e.metaKey);
        selDrag.current = { mode: 'move', sx: x, sy: y, px: e.clientX, py: e.clientY, ox: rect.x, oy: rect.y, moved: false };
      } else {
        st.clearSelection();
        selDrag.current = { mode: 'new', sx: Math.max(0, Math.min(pixels.w - 1, x)), sy: Math.max(0, Math.min(pixels.h - 1, y)), px: e.clientX, py: e.clientY, ox: 0, oy: 0, moved: false };
      }
      return;
    }
    if (activeTool === 'replace') {
      if (x < 0 || y < 0 || x >= pixels.w || y >= pixels.h) return;
      const c = getPx(pixels, x, y);
      if (!c[3]) return;
      st.set(button === 2 ? { primary: c } : { replaceFrom: c });
      if (button === 2) st.pushRecent(rgbaToHex(c[0], c[1], c[2]));
      return;
    }
    if (blocked()) return;
    st.snapshot();
    stroke.current = { button, start: [x, y], last: [x, y], shaded: new Set(), painted: new Set(), preview: [] };

    if (activeTool === 'fill') {
      const color = button === 2 ? st.secondary : st.primary;
      const mx = pixels.w - 1 - x;
      const before = mirror && mx !== x ? getPx(pixels, mx, y).join() : null;
      floodFill(pixels, x, y, color);
      if (before !== null && getPx(pixels, mx, y).join() === before) floodFill(pixels, mx, y, color);
      stroke.current = null;
      st.touch(); onStrokeEnd();
      return;
    }
    if (activeTool === 'pencil' || activeTool === 'eraser') paint(brush(x, y, st.size), button);
    if (activeTool === 'shade') shade(brush(x, y, st.size), button);
    if (activeTool === 'line' || activeTool === 'rect') stroke.current.preview = brush(x, y, st.size);
    st.touch();
  }

  function onMove(e: React.PointerEvent) {
    if (!pixels) return;
    if (pan.current) { doPan(e); return; }
    if (move.current) { doMove(e); return; }
    if (resize.current) { doResize(e); return; }
    if (moveActive) setHoverHandle(handleAt(e));
    const [x, y] = toCell(e);
    setHover((h) => (h && h[0] === x && h[1] === y ? h : [x, y]));
    if (path && x >= 0 && y >= 0 && x < pixels.w && y < pixels.h) useCollab.getState().cursor(path, x, y);
    const sd = selDrag.current;
    if (sd) {
      if (!sd.moved && Math.hypot(e.clientX - sd.px, e.clientY - sd.py) < 3) return;
      sd.moved = true;
      if (sd.mode === 'move') {
        useEditor.getState().moveFloating(sd.ox + x - sd.sx, sd.oy + y - sd.sy);
      } else {
        const cx = Math.max(0, Math.min(pixels.w - 1, x)), cy = Math.max(0, Math.min(pixels.h - 1, y));
        useEditor.getState().setSelection({ x: Math.min(sd.sx, cx), y: Math.min(sd.sy, cy), w: Math.abs(cx - sd.sx) + 1, h: Math.abs(cy - sd.sy) + 1 });
      }
      return;
    }
    const st = stroke.current;
    if (!st) return;
    const s = useEditor.getState();
    if (s.tool === 'pencil' || s.tool === 'eraser' || s.tool === 'shade') {
      if (st.last[0] === x && st.last[1] === y) return;
      const pts = linePoints(st.last[0], st.last[1], x, y).flatMap(([px, py]) => brush(px, py, s.size));
      if (s.tool === 'shade') shade(pts, st.button); else paint(pts, st.button);
      st.last = [x, y];
      s.touch();
    } else if (s.tool === 'line' || s.tool === 'rect') {
      let [ex, ey] = [x, y];
      if (e.shiftKey && s.tool === 'line') {
        const dx = x - st.start[0], dy = y - st.start[1];
        if (Math.abs(dx) > 2 * Math.abs(dy)) ey = st.start[1];
        else if (Math.abs(dy) > 2 * Math.abs(dx)) ex = st.start[0];
        else { const m = Math.max(Math.abs(dx), Math.abs(dy)); ex = st.start[0] + Math.sign(dx) * m; ey = st.start[1] + Math.sign(dy) * m; }
      }
      const filled = s.tool === 'rect' && (s.fillShapes || e.shiftKey);
      const pts = s.tool === 'line'
        ? linePoints(st.start[0], st.start[1], ex, ey).flatMap(([px, py]) => brush(px, py, s.size))
        : filled
          ? rectPoints(st.start[0], st.start[1], ex, ey, true)
          : rectPoints(st.start[0], st.start[1], ex, ey, false).flatMap(([px, py]) => brush(px, py, s.size));
      st.preview = withMirror(pts);
      render();
    }
  }

  function onUp() {
    if (pan.current) { endPan(); return; }
    if (move.current) { endMove(); return; }
    if (resize.current) { endResize(); return; }
    if (selDrag.current) {
      const sd = selDrag.current;
      selDrag.current = null;
      if (sd.mode === 'new' && !sd.moved) useEditor.getState().setSelection(null);
      return;
    }
    const st = stroke.current;
    if (!st) return;
    const s = useEditor.getState();
    if ((s.tool === 'line' || s.tool === 'rect') && st.preview.length) {
      const color: RGBA = st.button === 2 ? s.secondary : s.primary;
      const seen = new Set<string>();
      for (const [x, y] of st.preview) {
        const k = x + ',' + y;
        if (seen.has(k)) continue;
        seen.add(k);
        blendPx(s.pixels!, x, y, color);
      }
    }
    stroke.current = null;
    s.touch();
    if (s.tool !== 'eraser' && s.tool !== 'shade') {
      const c = st.button === 2 ? s.secondary : s.primary;
      if (c[3]) s.pushRecent(rgbaToHex(c[0], c[1], c[2]));
    }
    onStrokeEnd();
  }

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = useEditor.getState();
      const dir = e.deltaY < 0 ? 1 : -1;
      let next = s.zoom * (dir > 0 ? 1.15 : 1 / 1.15);
      next = next >= 1 ? Math.round(next) : Math.round(next * 100) / 100;
      if (next === s.zoom) next = s.zoom + dir * (s.zoom < 1 ? 0.05 : 1);
      s.set({ zoom: Math.max(MIN_ZOOM, Math.min(64, next)) });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const resizeCursor: Record<Corner, string> = { tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize' };
  const activeCorner = resize.current?.corner ?? hoverHandle;
  const cursor = panning ? 'grabbing'
    : activeCorner ? resizeCursor[activeCorner]
      : moveActive ? 'move' : tool === 'select' ? (selection && hover && hover[0] >= selection.x && hover[1] >= selection.y && hover[0] < selection.x + selection.w && hover[1] < selection.y + selection.h ? 'move' : 'crosshair') : tool === 'picker' || tool === 'replace' ? 'copy' : tool === 'fill' ? 'cell' : 'crosshair';

  return (
    <div ref={wrapRef} className="canvas-wrap" onContextMenu={(e) => e.preventDefault()}>
      {pixels && (
        <div className="canvas-frame checker" style={{ width: pixels.w * zoom, height: pixels.h * zoom }}>
          <canvas
            ref={canvasRef}
            className="pixel"
            style={{ cursor }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={() => { setHover(null); setHoverHandle(null); useCollab.getState().cursorOff(); }}
          />
          <RemoteCursors path={path} zoom={zoom} />
          {showOriginal && <span className="canvas-badge">{t('editor.original')}</span>}
        </div>
      )}
      {pixels && hover && hover[0] >= 0 && hover[1] >= 0 && hover[0] < pixels.w && hover[1] < pixels.h && (
        <div className="canvas-coords">
          x {hover[0]} · y {hover[1]}
        </div>
      )}
    </div>
  );
}
