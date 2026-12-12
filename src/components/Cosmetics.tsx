import { useT } from '../i18n';
import './Cosmetics.css';

interface Icon { rows: string[]; palette: Record<string, string> }

const ICONS: Record<string, Icon> = {
  pickaxe: {
    rows: ['.GGGGGG.', 'GG.BB.GG', 'G..BB..G', '...BB...', '...BB...', '...BB...', '...BB...', '...BB...'],
    palette: { G: '#b9c3cf', B: '#8a5a2b' },
  },
  heart: {
    rows: ['.RR..RR.', 'RWRRRRRR', 'RRRRRRRR', 'RRRRRRRR', '.RRRRRR.', '..RRRR..', '...RR...', '........'],
    palette: { R: '#ef4b4b', W: '#ffb4b4' },
  },
  creeper: {
    rows: ['GGGGGGGG', 'GGGGGGGG', 'GKKGGKKG', 'GKKGGKKG', 'GGGKKGGG', 'GGKKKKGG', 'GGKGGKGG', 'GGGGGGGG'],
    palette: { G: '#4caf50', K: '#0e1015' },
  },
  sword: {
    rows: ['...WW...', '...WW...', '...WW...', '...WW...', '...WW...', '.YYYYYY.', '...BB...', '...BB...'],
    palette: { W: '#dfe6ee', Y: '#f4b740', B: '#8a5a2b' },
  },
  flame: {
    rows: ['...O....', '...OO...', '..OOO.O.', '.OOYOOO.', '.OYYYOO.', 'OOYYYYOO', 'OOYYYYOO', '.OOYYOO.'],
    palette: { O: '#f4743b', Y: '#ffd24a' },
  },
  gem: {
    rows: ['........', '..WCCC..', '.WCCCCC.', 'CCCCCCCD', '.CCCCCD.', '..CCCD..', '...CD...', '........'],
    palette: { W: '#ffffff', C: '#5ee6e0', D: '#2aa5b0' },
  },
  emerald: {
    rows: ['........', '..WGGG..', '.WGGGGG.', 'GGGGGGGD', '.GGGGGD.', '..GGGD..', '...GD...', '........'],
    palette: { W: '#d6ffd9', G: '#3ddc6c', D: '#1f8c43' },
  },
  star: {
    rows: ['...YY...', '...YY...', 'YYYYYYYY', '.YYYYYY.', '..YYYY..', '.YYYYYY.', '.YY..YY.', 'YY....YY'],
    palette: { Y: '#f4b740' },
  },
};

export const BADGE_IDS = Object.keys(ICONS);
export const FRAME_IDS = ['grass', 'lapis', 'redstone', 'gold', 'amethyst', 'diamond', 'rainbow'];

export function PixelIcon({ id, size = 16 }: { id: string; size?: number }) {
  const icon = ICONS[id];
  if (!icon) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
      {icon.rows.flatMap((row, y) => [...row].map((ch, x) => (ch === '.' ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={icon.palette[ch]} />)))}
    </svg>
  );
}

export function UserBadge({ id, size = 16 }: { id?: string; size?: number }) {
  const t = useT();
  if (!id || !ICONS[id]) return null;
  return <span className="user-badge" title={t(`px.items.${id}`)}><PixelIcon id={id} size={size} /></span>;
}
