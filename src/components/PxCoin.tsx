export function PxCoin({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" style={{ flex: 'none' }}>
      <path fill="#a8741a" d="M2 0h4v1h1v1h1v4H7v1H6v1H2V7H1V6H0V2h1V1h1z" />
      <path fill="#f4b740" d="M2 1h4v1h1v4H6v1H2V6H1V2h1z" />
      <path fill="#ffe08a" d="M2 2h2v1H3v2H2z" />
      <path fill="#c58a22" d="M4 3h1v2H4z" />
    </svg>
  );
}
