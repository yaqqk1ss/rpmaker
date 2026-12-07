import { useMemo, useRef } from 'react';
import { bufferDuration } from '../../lib/sounds';

const BARS = 160;

/** Пики громкости буфера — по максимуму амплитуды в каждом «столбике» волны */
function peaks(buffer: AudioBuffer, n: number): number[] {
  const data = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / n));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let max = 0;
    const from = i * step;
    for (let j = from; j < from + step && j < data.length; j++) max = Math.max(max, Math.abs(data[j]));
    out.push(max);
  }
  return out;
}

function fmt(t: number) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

/** Волна буфера с перетаскиваемыми границами обрезки (как в обычных аудиоредакторах) */
export function Waveform({ buffer, start, end, onChange }: {
  buffer: AudioBuffer; start: number; end: number; onChange(start: number, end: number): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<'start' | 'end' | null>(null);
  const bars = useMemo(() => peaks(buffer, BARS), [buffer]);
  const duration = bufferDuration(buffer);

  function timeAt(clientX: number) {
    const el = ref.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return p * duration;
  }

  function beginDrag(which: 'start' | 'end') {
    return (e: React.PointerEvent) => {
      e.preventDefault();
      drag.current = which;
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    };
  }
  function onMove(e: React.PointerEvent) {
    if (!drag.current) return;
    const t = timeAt(e.clientX);
    if (drag.current === 'start') onChange(Math.min(t, end - 0.05), end);
    else onChange(start, Math.max(t, start + 0.05));
  }
  function endDrag() { drag.current = null; }

  const pStart = duration ? (start / duration) * 100 : 0;
  const pEnd = duration ? (end / duration) * 100 : 100;

  return (
    <div className="waveform">
      <div className="waveform-strip" ref={ref} onPointerMove={onMove} onPointerUp={endDrag} onPointerLeave={endDrag}>
        <div className="waveform-bars">
          {bars.map((v, i) => {
            const inSel = (i / BARS) * 100 >= pStart && (i / BARS) * 100 <= pEnd;
            return <span key={i} className={inSel ? 'on' : ''} style={{ height: `${Math.max(6, v * 100)}%` }} />;
          })}
        </div>
        <div className="waveform-dim" style={{ left: 0, width: `${pStart}%` }} />
        <div className="waveform-dim" style={{ right: 0, width: `${100 - pEnd}%` }} />
        <div
          className="waveform-handle waveform-handle-start" style={{ left: `${pStart}%` }}
          onPointerDown={beginDrag('start')} role="slider" aria-label="start" aria-valuenow={start}
        >
          <span className="waveform-time">{fmt(start)}</span>
        </div>
        <div
          className="waveform-handle waveform-handle-end" style={{ left: `${pEnd}%` }}
          onPointerDown={beginDrag('end')} role="slider" aria-label="end" aria-valuenow={end}
        >
          <span className="waveform-time">{fmt(end)}</span>
        </div>
      </div>
      <div className="waveform-foot"><span>00:00.00</span><span>{fmt(duration)}</span></div>
    </div>
  );
}
