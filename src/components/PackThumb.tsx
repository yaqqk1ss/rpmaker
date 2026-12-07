import { Pack } from '../lib/packs';
import { LogoMark } from './Logo';

/**
 * Превью пака в своём аккаунте: если сам загрузил скриншот — показываем его (вне зависимости
 * от статуса модерации, это же свой пак), иначе pack.png, иначе мозаика из текстур.
 */
export function PackThumb({ pack, size = 'card' }: { pack: Pack; size?: 'card' | 'sm' }) {
  const tex = Object.values(pack.textures).slice(0, 9);
  const shot = pack.screenshots?.[0];
  return (
    <div className={`pack-thumb checker pack-thumb-${size}`}>
      {shot ? (
        <img src={shot.data} alt="" className="pack-thumb-shot" draggable={false} />
      ) : pack.icon ? (
        <img src={pack.icon} alt="" className="pack-thumb-icon" draggable={false} />
      ) : tex.length ? (
        <div className="pack-thumb-mosaic" style={{ gridTemplateColumns: `repeat(${tex.length > 4 ? 3 : tex.length > 1 ? 2 : 1}, 1fr)` }}>
          {tex.map((t) => <img key={t.path} src={t.data} alt="" draggable={false} />)}
        </div>
      ) : (
        <div className="pack-thumb-empty"><LogoMark size={48} /></div>
      )}
    </div>
  );
}
