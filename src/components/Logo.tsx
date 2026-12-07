/** Логотип: пиксельная «кисть-блок» + надпись */
export function Logo({ size = 18, mark = true }: { size?: number; mark?: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.6 }}>
      {mark && <LogoMark size={size * 1.4} />}
      <span className="h-logo" style={{ fontSize: size }}>
        RP<span style={{ color: 'var(--grass)' }}>Maker</span>
      </span>
    </span>
  );
}

export function LogoMark({ size = 24 }: { size?: number }) {
  // 8×8 пиксельный значок: блок с мазком кисти
  const px = [
    '..gggg..',
    '.gGGGgg.',
    'gGGgggdg',
    'gggddddg',
    'dddyyddd',
    'ddyyyddd',
    '.dyydd..',
    '..yy....',
  ];
  const colors: Record<string, string> = { g: '#5fd068', G: '#8ee58f', d: '#8b5e3c', y: '#f4b740' };
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden>
      {px.flatMap((row, y) => row.split('').map((c, x) =>
        colors[c] ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={colors[c]} /> : null))}
    </svg>
  );
}
