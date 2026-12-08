import { useCallback, useEffect, useRef, useState } from 'react';
import {
  blendPx, brush, compositeLayers, floodFill, getPx, linePoints, MIN_ZOOM, rectPoints, RGBA, shadePx, shiftPixels, useEditor,
} from './store';
import { rgbaToHex } from '../../lib/textures';
import { useT } from '../../i18n';

interface Props {
  showOriginal: boolean;
  onStrokeEnd(): void;
}

/** Холст: отрисовка текстуры с увеличением, сетка, курсор и все инструменты */
export function PixelCanvas({ showOriginal, onStrokeEnd }: Props) {
  const t = useT();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bufRef = useRef<HTMLCanvasElement>(document.createElement('canvas'));
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [panning, setPanning] = useState(false);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const move = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const stroke = useRef<{ button: number; start: [number, number]; last: [number, number]; shaded: Set<number>; painted: Set<number>; preview: [number, number][] } | null>(null);

  const pixels = useEditor((s) => s.pixels);
  const path = useEditor((s) => s.path);
  const original = useEditor((s) => s.original);
  const layers = useEditor((s) => s.layers);
  const moveActive = useEditor((s) => s.moveActive);
  const rev = useEditor((s) => s.rev);
  const zoom = useEditor((s) => s.zoom);
  const grid = useEditor((s) => s.grid);
  const tool = useEditor((s) => s.tool);
  const size = useEditor((s) => s.size);
  const primary = useEditor((s) => s.primary);
  const mirror = useEditor((s) => s.mirror);

  /* ---------- Подбор масштаба под окно при открытии текстуры ---------- */
  useEffect(() => {
    if (!pixels || !wrapRef.current) return;
    const { clientWidth: cw, clientHeight: ch } = wrapRef.current;
    const raw = Math.min((cw - 80) / pixels.w, (ch - 80) / pixels.h);
    // для маленьких текстур — целый шаг (чёткие пиксели), для огромных — дробный, чтобы влезли целиком
    const fit = raw >= 1 ? Math.floor(raw) : raw;
    useEditor.getState().set({ zoom: Math.max(MIN_ZOOM, Math.min(fit, 48)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixels?.w, pixels?.h, path]);

  /* ---------- Отрисовка ----------
   * Во время перемещения слоя (move.current) буфер НЕ пересобирается на каждое
   * движение мыши — это O(w×h) на пиксельные данные плюс компоновка слоёв, и на
   * большом холсте (после апскейла под фото) при 60+ событиях в секунду ощутимо
   * подвисает. Пока идёт перетаскивание, буфер просто рисуется со сдвигом
   * (дешёвый blit), а реальный сдвиг пикселей считается один раз на отпускании. */
  const render = useCallback(() => {
    const c = canvasRef.current;
    const buf = bufRef.current;
    const mv = move.current;
    if (!mv) {
      const src = showOriginal && original ? original : layers.length > 1 ? compositeLayers(layers) : pixels;
      if (!src) return;
      buf.width = src.w; buf.height = src.h;
      buf.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(src.data), src.w, src.h), 0, 0);
    }
    const w = buf.width, h = buf.height;
    if (!c || !w) return;

    c.width = w * zoom; c.height = h * zoom;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(buf, (mv?.dx ?? 0) * zoom, (mv?.dy ?? 0) * zoom, c.width, c.height);

    // предпросмотр линии/прямоугольника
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
      // каждые 8 пикселей — линия поярче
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

    // курсор
    if (hover && !showOriginal) {
      const pts = tool === 'fill' || tool === 'picker' ? [hover] : brush(hover[0], hover[1], tool === 'line' || tool === 'rect' ? 1 : size);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      for (const [x, y] of pts) ctx.strokeRect(x * zoom + 1, y * zoom + 1, zoom - 2, zoom - 2);
    }
  }, [pixels, original, layers, showOriginal, zoom, grid, hover, tool, size, primary, mirror]);

  useEffect(render, [render, rev]);

  /* ---------- Указатель ---------- */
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
      if (painted.has(k)) continue; // за один мазок пиксель смешивается один раз
      painted.add(k);
      blendPx(p, x, y, color);
    }
  };

  const shade = (pts: [number, number][], button: number) => {
    const p = useEditor.getState().pixels!;
    for (const [x, y] of withMirror(pts)) {
      const k = y * p.w + x;
      if (stroke.current!.shaded.has(k)) continue; // один раз за мазок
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

  /** Средняя кнопка (колёсико) — зажать и тащить, чтобы перемещать холст */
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

  /** Ctrl+T — сдвинуть содержимое активного слоя, как Free Transform в Фотошопе (только перемещение) */
  function beginMove(e: React.PointerEvent) {
    const p = useEditor.getState().pixels;
    if (!p) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    useEditor.getState().snapshot();
    move.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
  }
  function doMove(e: React.PointerEvent) {
    const mv = move.current;
    if (!mv) return;
    mv.dx = Math.round((e.clientX - mv.x) / zoom);
    mv.dy = Math.round((e.clientY - mv.y) / zoom);
    render();
  }
  function endMove() {
    const mv = move.current;
    if (!mv) return;
    move.current = null;
    if (!mv.dx && !mv.dy) { render(); return; } // никуда не сдвинули — отменять нечего, просто убрать превью
    const p = useEditor.getState().pixels!;
    p.data.set(shiftPixels(p, mv.dx, mv.dy).data);
    useEditor.getState().touch();
    onStrokeEnd();
  }
  /** Переключение окна (Alt+Tab) посреди перетаскивания — pointercancel не всегда долетает,
   *  поэтому на потере фокуса сами отменяем сдвиг, а не тихо обрезаем его при возврате */
  useEffect(() => {
    const onBlur = () => {
      // пиксели во время перетаскивания не трогаем (см. doMove) — достаточно сбросить
      // превью-сдвиг, откатывать нечего
      if (!move.current) return;
      move.current = null;
      render();
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onDown(e: React.PointerEvent) {
    if (!pixels) return;
    if (e.button === 1) { beginPan(e); return; }
    if (moveActive) { beginMove(e); return; }
    if (showOriginal) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    const [x, y] = toCell(e);
    const st = useEditor.getState();
    const button = e.button === 2 ? 2 : 0;
    const activeTool = e.altKey ? 'picker' : st.tool;

    if (activeTool === 'picker') { pick(x, y, button); return; }
    st.snapshot();
    stroke.current = { button, start: [x, y], last: [x, y], shaded: new Set(), painted: new Set(), preview: [] };

    if (activeTool === 'fill') {
      const color = button === 2 ? st.secondary : st.primary;
      const mx = pixels.w - 1 - x;
      const before = mirror && mx !== x ? getPx(pixels, mx, y).join() : null;
      floodFill(pixels, x, y, color);
      // зеркальная заливка — только если та область не залилась первой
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
    const [x, y] = toCell(e);
    setHover((h) => (h && h[0] === x && h[1] === y ? h : [x, y]));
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
        // Shift — горизонталь/вертикаль/45°
        const dx = x - st.start[0], dy = y - st.start[1];
        if (Math.abs(dx) > 2 * Math.abs(dy)) ey = st.start[1];
        else if (Math.abs(dy) > 2 * Math.abs(dx)) ex = st.start[0];
        else { const m = Math.max(Math.abs(dx), Math.abs(dy)); ex = st.start[0] + Math.sign(dx) * m; ey = st.start[1] + Math.sign(dy) * m; }
      }
      const filled = s.tool === 'rect' && (s.fillShapes || e.shiftKey);
      // толщина (s.size) — как у кисти; заливке толщина не нужна, у неё и так сплошная заливка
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

  /* ---------- Колесо: Ctrl/обычное — масштаб ---------- */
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

  const cursor = panning ? 'grabbing' : moveActive ? 'move' : tool === 'picker' ? 'copy' : tool === 'fill' ? 'cell' : 'crosshair';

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
            onPointerLeave={() => setHover(null)}
          />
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
